"""GEO-007: conservative OSM simple-footprint extrusion in GEO-005 frame."""
import argparse
import hashlib
import json
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from import_roads import build, encode
from terrain_roads import DEM, local

def cross(a,b,c):
    return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])

def area2(p):
    return sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(p,p[1:]+p[:1]))

def intersects(a,b,c,d):
    def on(a,b,c):
        return abs(cross(a,b,c))<1e-8 and all(min(a[i],b[i])-1e-8<=c[i]<=max(a[i],b[i])+1e-8 for i in (0,1))
    v=[cross(a,b,c),cross(a,b,d),cross(c,d,a),cross(c,d,b)]
    return (v[0]*v[1]<0 and v[2]*v[3]<0) or any((on(a,b,c),on(a,b,d),on(c,d,a),on(c,d,b)))

def polygon(p):
    if len(p)<3 or len(p)>512 or len(set(p))!=len(p): raise ValueError("invalid ring")
    n=len(p)
    for i in range(n):
        for j in range(i+1,n):
            if j==i+1 or (i==0 and j==n-1): continue
            if intersects(p[i],p[(i+1)%n],p[j],p[(j+1)%n]): raise ValueError("self intersection")
    if abs(area2(p))<.02: raise ValueError("degenerate ring")
    if area2(p)<0: p=list(reversed(p))
    # Remove collinear vertices to avoid zero area roof triangles.
    while len(p)>3:
        k=next((i for i in range(len(p)) if abs(cross(p[i-1],p[i],p[(i+1)%len(p)]))<1e-8),None)
        if k is None: break
        p.pop(k)
    ids=list(range(len(p))); faces=[]
    while len(ids)>3:
        for k,b in enumerate(ids):
            a,c=ids[k-1],ids[(k+1)%len(ids)]
            if cross(p[a],p[b],p[c])<=1e-8: continue
            if any(all(cross(p[u],p[v],p[q])>=-1e-8 for u,v in ((a,b),(b,c),(c,a))) for q in ids if q not in (a,b,c)): continue
            faces.append([a,b,c]);ids.pop(k);break
        else: raise ValueError("triangulation failed")
    faces.append(ids)
    return p,faces

def height(tags):
    for k,mult,kind in (("height",1,"osm_height"),("building:levels",3.2,"levels_estimate")):
        s=tags.get(k,"").strip()
        if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?(?:\s*m)?",s) and (k=="height" or not s.endswith("m")):
            h=float(s.removesuffix("m").strip())*mult
            if 1<=h<=500: return h,kind
    return 9.6,"default_estimate"

def generate(raw,box,dem,graded):
    graph=build(raw,box)
    if graph["source_sha256"]!=graded["source_osm_sha256"] or hashlib.sha256(encode(graph)).hexdigest()!=graded["source_graph_sha256"]:
        raise ValueError("world source mismatch")
    origin=tuple(graded["frame"]["origin_lon_lat"])
    if origin!=((box[0]+box[2])/2,(box[1]+box[3])/2) or dem.sources!=graded["dem_sources"] or dem.sample(*origin)!=graded["frame"]["reference_dem_m"]:
        raise ValueError("world frame or DEM mismatch")
    root=ET.fromstring(raw); nodes={n.get("id"):(float(n.get("lon")),float(n.get("lat"))) for n in root.findall("node")}
    def tags(e):return {t.get("k"):t.get("v") for t in e.findall("tag")}
    complex_members=set(); relations=[]
    for rel in root.findall("relation"):
        t=tags(rel)
        if "building" in t or "building:part" in t or t.get("type")=="building":
            relations.append(rel.get("id"))
            complex_members.update(m.get("ref") for m in rel.findall("member") if m.get("type")=="way")
    result=[]; withheld=[]; ref=graded["frame"]["reference_dem_m"]
    for w in sorted(root.findall("way"),key=lambda w:int(w.get("id"))):
        t=tags(w)
        if "building" not in t:continue
        wid=w.get("id")
        def hold(reason):withheld.append({"id":wid,"reason":reason})
        if wid in complex_members or "building:part" in t or t["building"] in ("no","roof","bridge") or "min_height" in t or "building:min_level" in t:
            hold("complex_or_elevated");continue
        refs=[n.get("ref") for n in w.findall("nd")]
        if len(refs)<4 or refs[0]!=refs[-1] or any(n not in nodes for n in refs):hold("incomplete_ring");continue
        geo=[nodes[n] for n in refs[:-1]]
        if not all(box[0]<=x<=box[2] and box[1]<=y<=box[3] for x,y in geo):hold("outside_bounds");continue
        try:
            ring,roof=polygon([tuple(round(v,3) for v in local(*g,origin)) for g in geo])
            # Conservative vertical foundation: constant lowest observed ground, flat roof.
            base=round(min(dem.sample(*g) for g in geo)-ref,3)
        except ValueError as e:hold(str(e));continue
        h,kind=height(t); top=round(base+h,3);n=len(ring)
        vertices=[[x,base,z] for x,z in ring]+[[x,top,z] for x,z in ring]
        triangles=[]
        for a,b,c in roof:triangles.extend(([a,b,c],[a+n,c+n,b+n]))
        for i in range(n):
            j=(i+1)%n;triangles.extend(([i,i+n,j],[j,i+n,j+n]))
        result.append({"id":wid,"building":t["building"],"height_m":h,"height_source":kind,"vertices_xyz_m":vertices,"triangles":triangles})
    return {"schema":"turing.geoworld.buildings.v0","source_osm_sha256":graph["source_sha256"],"graded_world_sha256":hashlib.sha256(encode(graded)).hexdigest(),"frame":graded["frame"],"attribution":graded["attribution"],"license":graph["license"],"buildings":result,"withheld":withheld,"withheld_relations":sorted(relations)}

def obj(w):
    lines=["# OSM building footprints; provisional flat extrusions"];offset=1
    for b in w["buildings"]:
        lines.extend("v %.3f %.3f %.3f"%tuple(p) for p in b["vertices_xyz_m"])
        lines.extend("f %d %d %d"%tuple(i+offset for i in f) for f in b["triangles"])
        offset+=len(b["vertices_xyz_m"])
    return ("\n".join(lines)+"\n").encode()

def main():
    p=argparse.ArgumentParser()
    for name in ("osm","dem","graded","out"):p.add_argument(name,type=Path)
    p.add_argument("--bbox",type=float,nargs=4,required=True);a=p.parse_args()
    w=generate(a.osm.read_bytes(),a.bbox,DEM(a.dem),json.loads(a.graded.read_bytes()))
    a.out.mkdir(exist_ok=False);(a.out/"buildings.json").write_bytes(encode(w));(a.out/"buildings.obj").write_bytes(obj(w))
    print(json.dumps({"buildings":len(w["buildings"]),"withheld":len(w["withheld"]),"relations":len(w["withheld_relations"]),"height_sources":Counter(b["height_source"] for b in w["buildings"]),"triangles":sum(len(b["triangles"]) for b in w["buildings"]),"max_height_m":max((b["height_m"] for b in w["buildings"]),default=0),"holds":Counter(b["reason"] for b in w["withheld"])},sort_keys=True))
if __name__=="__main__":main()
