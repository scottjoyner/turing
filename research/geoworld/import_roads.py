"""Bounded OSM XML road graph and planar mesh proof of concept (stdlib only)."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

ROAD_CLASSES = frozenset("motorway motorway_link trunk trunk_link primary primary_link secondary secondary_link tertiary tertiary_link unclassified residential living_street service".split())
ATTRIBUTION = "© OpenStreetMap contributors"
MAX_BYTES = 10_000_000
RADIUS = 6371008.8

def encode(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)+"\n").encode()

def intersects(a, b, bounds):
    # Liang-Barsky intersection in longitude/latitude space.
    x, y = a
    dx, dy = b[0]-x, b[1]-y
    lo, hi = 0.0, 1.0
    for p, q in ((-dx,x-bounds[0]),(dx,bounds[2]-x),(-dy,y-bounds[1]),(dy,bounds[3]-y)):
        if p == 0:
            if q < 0:
                return False
        elif p < 0:
            lo = max(lo, q/p)
        else:
            hi = min(hi, q/p)
        if lo > hi:
            return False
    return True

def build(raw, bounds):
    if len(raw) > MAX_BYTES or b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise ValueError("input exceeds limit or declares XML entities")
    if len(bounds)!=4 or not all(math.isfinite(v) for v in bounds):
        raise ValueError("invalid bounds")
    west,south,east,north=bounds
    if not (-180<=west<east<=180 and -85<=south<north<=85 and east-west<=0.05 and north-south<=0.05):
        raise ValueError("only small bounded local extracts are supported")
    root=ET.fromstring(raw)
    if root.tag!="osm":
        raise ValueError("expected osm XML")
    lon0,lat0=(west+east)/2,(south+north)/2
    def project(p):
        return [round(RADIUS*math.radians(p[0]-lon0)*math.cos(math.radians(lat0)),3),
                round(-RADIUS*math.radians(p[1]-lat0),3)]
    nodes={}
    for n in root.findall("node"):
        key=int(n.attrib["id"])
        lon,lat=float(n.attrib["lon"]),float(n.attrib["lat"])
        if key in nodes or not(-180<=lon<=180 and -90<=lat<=90):
            raise ValueError("duplicate or invalid node")
        nodes[key]=(lon,lat)
    segments=[]
    seen=set()
    missing=degenerate=0
    for w in sorted(root.findall("way"),key=lambda x:int(x.attrib["id"])):
        wid=int(w.attrib["id"])
        if wid in seen:
            raise ValueError("duplicate way")
        seen.add(wid)
        tags={t.attrib["k"]:t.attrib["v"] for t in w.findall("tag")}
        if tags.get("highway") not in ROAD_CLASSES:
            continue
        refs=[int(n.attrib["ref"]) for n in w.findall("nd")]
        for i,(a,b) in enumerate(zip(refs,refs[1:])):
            if a not in nodes or b not in nodes:
                missing+=1
                continue
            if not intersects(nodes[a],nodes[b],bounds):
                continue
            pa,pb=project(nodes[a]),project(nodes[b])
            length=math.dist(pa,pb)
            if length==0:
                degenerate+=1
                continue
            ow=tags.get("oneway")
            direction="reverse" if ow=="-1" else "forward" if ow in ("yes","1","true") or (ow is None and (tags.get("junction")=="roundabout" or tags["highway"]=="motorway")) else "both" if ow in (None,"no","0","false") else "unknown"
            segments.append({"id":f"{wid}:{i}","a":a,"b":b,"highway":tags["highway"],
                "direction":direction,"length_m":round(length,3),
                "tags":{k:tags[k] for k in ("name","lanes","maxspeed","bridge","tunnel","layer","access","motor_vehicle","junction","oneway") if k in tags}})
    used=sorted({s[k] for s in segments for k in ("a","b")})
    points={str(n):project(nodes[n]) for n in used}
    return {"schema":"turing.geoworld.road-graph.v0","source_sha256":hashlib.sha256(raw).hexdigest(),
            "attribution":ATTRIBUTION,"license":"ODbL-1.0","source_bounds":list(bounds),
            "frame":{"origin_lon":lon0,"origin_lat":lat0,"x":"east","y":"up","z":"south","projection":"local spherical equirectangular; not survey grade"},
            "nodes_xz_m":points,"segments":segments,"diagnostics":{"missing_reference_pairs":missing,"degenerate_pairs":degenerate}}

def mesh_obj(graph):
    # Debug road ribbons only; widths estimated, no elevation, collision or junction stitching.
    lines=["# "+ATTRIBUTION,"# Planar provisional road ribbons, no elevation"]
    for i,s in enumerate(graph["segments"]):
        a,b=(graph["nodes_xz_m"][str(s[k])] for k in ("a","b"))
        dx,dz=b[0]-a[0],b[1]-a[1]
        half=1.75 if s["highway"]=="service" else 3.5
        d=math.hypot(dx,dz)
        nx,nz=-dz/d*half,dx/d*half
        for x,z in ((a[0]+nx,a[1]+nz),(a[0]-nx,a[1]-nz),(b[0]-nx,b[1]-nz),(b[0]+nx,b[1]+nz)):
            lines.append(f"v {x:.3f} 0 {z:.3f}")
        j=i*4+1
        lines.extend((f"f {j} {j+2} {j+1}",f"f {j} {j+3} {j+2}"))
    return ("\n".join(lines)+"\n").encode()

def main():
    p=argparse.ArgumentParser()
    p.add_argument("input",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--bbox",type=float,nargs=4,required=True)
    args=p.parse_args()
    if args.input.stat().st_size>MAX_BYTES:
        p.error("input exceeds byte limit")
    graph=build(args.input.read_bytes(),args.bbox)
    args.output.mkdir(parents=True,exist_ok=True)
    (args.output/"roads.json").write_bytes(encode(graph))
    (args.output/"roads.obj").write_bytes(mesh_obj(graph))
    print(json.dumps({"nodes":len(graph["nodes_xz_m"]),"segments":len(graph["segments"]),
          "road_centerline_km":round(sum(s["length_m"] for s in graph["segments"])/1000,3),
          "triangles":2*len(graph["segments"]),**graph["diagnostics"]},sort_keys=True))

if __name__=="__main__":
    main()
