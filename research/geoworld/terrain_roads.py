"""GEO-005: local WGS84 horizontal frame, Terrarium DEM, provisional graded roads."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image
from import_roads import build, encode

A=6378137.0
E2=6.6943799901413165e-3
ATTRIBUTION="Mapzen Terrain Tiles / USGS National Elevation Dataset; see https://github.com/tilezen/joerd/blob/master/docs/attribution.md"

def ecef(lon,lat):
    l,p=map(math.radians,(lon,lat))
    n=A/math.sqrt(1-E2*math.sin(p)**2)
    return (n*math.cos(p)*math.cos(l),n*math.cos(p)*math.sin(l),n*(1-E2)*math.sin(p))

def local(lon,lat,origin):
    l,p=map(math.radians,origin)
    d=[a-b for a,b in zip(ecef(lon,lat),ecef(*origin))]
    east=-math.sin(l)*d[0]+math.cos(l)*d[1]
    north=-math.sin(p)*math.cos(l)*d[0]-math.sin(p)*math.sin(l)*d[1]+math.cos(p)*d[2]
    return east,-north

def pixel(lon,lat,z):
    if not (-180<=lon<180 and -85<lat<85 and type(z) is int and 0<=z<=18):
        raise ValueError("invalid terrain coordinates")
    n=256*2**z
    return (n*(lon+180)/360-.5,n*(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2-.5)

def decode(rgb):
    r,g,b=rgb
    return r*256+g+b/256-32768

class DEM:
    def __init__(self,root,z=14):
        self.z=z
        self.tiles={}
        self.sources=[]
        for f in sorted(Path(root).glob(f"{z}_*.png")):
            if len(self.tiles)>=16 or f.stat().st_size>1000000: raise ValueError("tile budget")
            _,x,y=map(int,f.stem.split("_"))
            if not (0<=x<2**z and 0<=y<2**z): raise ValueError("invalid key")
            with Image.open(f) as im:
                if im.size!=(256,256) or im.mode!="RGB": raise ValueError("invalid terrain raster")
                self.tiles[x,y]=im.copy()
            self.sources.append({"file":f.name,"sha256":hashlib.sha256(f.read_bytes()).hexdigest(),
                "url":f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"})
    def cell(self,x,y):
        tile=self.tiles.get((x//256,y//256))
        if tile is None: raise ValueError("missing DEM coverage")
        return decode(tile.getpixel((x%256,y%256)))
    def sample(self,lon,lat):
        x,y=pixel(lon,lat,self.z); i,j=math.floor(x),math.floor(y); u,v=x-i,y-j
        return (1-v)*((1-u)*self.cell(i,j)+u*self.cell(i+1,j))+v*((1-u)*self.cell(i,j+1)+u*self.cell(i+1,j+1))

def grade(raw,box,dem):
    graph=build(raw,box)
    root=ET.fromstring(raw)
    nodes={str(n.attrib["id"]):(float(n.attrib["lon"]),float(n.attrib["lat"])) for n in root.findall("node")}
    origin=((box[0]+box[2])/2,(box[1]+box[3])/2)
    reference=dem.sample(*origin)
    def xyz(lon,lat):
        x,z=local(lon,lat,origin)
        return [round(x,3),round(dem.sample(lon,lat)-reference,3),round(z,3)]
    points={k:xyz(*nodes[k]) for k in graph["nodes_xz_m"]}
    roads=[]; withheld=[]
    for s in graph["segments"]:
        t=s["tags"]
        if any(t.get(k,"no") not in ("no","0","false") for k in ("bridge","tunnel")) or t.get("layer","0")!="0":
            withheld.append(s["id"]); continue
        a,b=nodes[str(s["a"])],nodes[str(s["b"])]
        length=math.dist(local(*a,origin),local(*b,origin))
        steps=max(1,math.ceil(length/8))
        samples=[xyz(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps) for i in range(steps+1)]
        samples[0]=points[str(s["a"])]; samples[-1]=points[str(s["b"])]
        roads.append({"id":s["id"],"a":s["a"],"b":s["b"],"highway":s["highway"],"samples_xyz_m":samples})
    # Geographic grid, shared terrain vertices, no missing height substitution.
    n=64
    grid=[xyz(box[0]+(box[2]-box[0])*i/n,box[3]-(box[3]-box[1])*j/n) for j in range(n+1) for i in range(n+1)]
    return {"schema":"turing.geoworld.graded-world.v0","source_graph_sha256":hashlib.sha256(encode(graph)).hexdigest(),
        "source_osm_sha256":graph["source_sha256"],"attribution":[graph["attribution"],ATTRIBUTION],"road_license":graph["license"],
        "dem_sources":dem.sources,"frame":{"origin_lon_lat":origin,"horizontal":"WGS84 ellipsoid tangent plane at h=0",
        "vertical":"relative source DEM heights; datum not reconciled to GPS ellipsoid","reference_dem_m":reference,"axes":"east/up/south"},
        "roads":roads,"withheld_grade_separated":withheld,"terrain":{"side":n+1,"vertices_xyz_m":grid}}

def mesh(world):
    t=world["terrain"]; n=t["side"]; lines=["# provisional terrain; "+ATTRIBUTION]
    for p in t["vertices_xyz_m"]: lines.append("v %.3f %.3f %.3f"%tuple(p))
    for j in range(n-1):
        for i in range(n-1):
            a=j*n+i+1; b=a+1; c=a+n; d=c+1
            lines.extend((f"f {a} {c} {b}",f"f {b} {c} {d}"))
    return ("\n".join(lines)+"\n").encode()

def road_mesh(world):
    lines=["# provisional DEM-draped roads; widths estimated, not collision-qualified"]
    idx=1
    for s in world["roads"]:
        half=1.75 if s["highway"]=="service" else 3.5
        for a,b in zip(s["samples_xyz_m"],s["samples_xyz_m"][1:]):
            dx,dz=b[0]-a[0],b[2]-a[2]; d=math.hypot(dx,dz)
            if d==0: continue
            nx,nz=-dz/d*half,dx/d*half
            for p,sign in ((a,1),(a,-1),(b,1),(b,-1)):
                lines.append("v %.3f %.3f %.3f"%(p[0]+sign*nx,p[1]+.08,p[2]+sign*nz))
            lines.extend((f"f {idx} {idx+2} {idx+1}",f"f {idx+1} {idx+2} {idx+3}"));idx+=4
    return ("\n".join(lines)+"\n").encode()

def main():
    p=argparse.ArgumentParser()
    p.add_argument("osm",type=Path);p.add_argument("dem",type=Path);p.add_argument("out",type=Path)
    p.add_argument("--bbox",nargs=4,type=float,required=True)
    a=p.parse_args(); w=grade(a.osm.read_bytes(),a.bbox,DEM(a.dem));a.out.mkdir(exist_ok=False)
    (a.out/"world.json").write_bytes(encode(w));(a.out/"terrain.obj").write_bytes(mesh(w));(a.out/"roads.obj").write_bytes(road_mesh(w))
    heights=[v[1]+w["frame"]["reference_dem_m"] for v in w["terrain"]["vertices_xyz_m"]]
    print(json.dumps({"roads":len(w["roads"]),"withheld":len(w["withheld_grade_separated"]),
        "road_samples":sum(len(s["samples_xyz_m"]) for s in w["roads"]),"terrain_vertices":len(heights),
        "terrain_triangles":2*(w["terrain"]["side"]-1)**2,"terrain_min_m":min(heights),"terrain_max_m":max(heights),
        "reference_dem_m":w["frame"]["reference_dem_m"],"dem_tiles":len(w["dem_sources"])}))
if __name__=="__main__": main()
