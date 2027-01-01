"""Build and verify a deterministic, independently addressable road-tile package."""
import argparse
import hashlib
import json
from pathlib import Path
from tile_roads import canonical, tile_graph

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def publish(graph, out, tile_m=256):
    partition = tile_graph(graph, tile_m)
    out = Path(out)
    out.mkdir(parents=False, exist_ok=False)
    entries = []
    for key, parts in sorted(partition["tiles"].items(), key=lambda item: tuple(map(int, item[0].split(":")))):
        x, z = map(int, key.split(":"))
        filename = f"tile_{x}_{z}.json"
        raw = canonical({"schema":"turing.geoworld.road-tile.v0", "key":[x,z],
                         "width_mm":partition["tile_width_mm"], "segments":parts})
        (out / filename).write_bytes(raw)
        entries.append({"key":[x,z], "file":filename, "bytes":len(raw),
                        "sha256":digest(raw), "pieces":len(parts)})
    manifest = {k:v for k,v in partition.items() if k != "tiles"}
    manifest.update({"schema":"turing.geoworld.road-package.v0", "tiles":entries,
                     "source_osm_sha256":graph.get("source_sha256"),
                     "piece_count":sum(e["pieces"] for e in entries)})
    (out / "manifest.json").write_bytes(canonical(manifest))
    return manifest

def verify(out):
    out = Path(out)
    raw = (out / "manifest.json").read_bytes()
    manifest = json.loads(raw)
    if raw != canonical(manifest) or manifest["schema"] != "turing.geoworld.road-package.v0":
        raise ValueError("invalid manifest")
    width = manifest["tile_width_mm"]
    if type(width) is not int or not 1000 <= width <= 4096000:
        raise ValueError("invalid tile width")
    seen = set()
    count = 0
    for entry in manifest["tiles"]:
        x,z = entry["key"]
        if type(x) is not int or type(z) is not int or (x,z) in seen:
            raise ValueError("invalid or duplicate key")
        seen.add((x,z))
        filename = f"tile_{x}_{z}.json"
        if entry["file"] != filename:
            raise ValueError("invalid file name")
        body = (out / filename).read_bytes()
        if len(body) != entry["bytes"] or digest(body) != entry["sha256"]:
            raise ValueError("tile digest mismatch")
        tile = json.loads(body)
        if body != canonical(tile) or tile["schema"] != "turing.geoworld.road-tile.v0" or tile["key"] != [x,z] or tile["width_mm"] != width:
            raise ValueError("invalid tile identity")
        if len(tile["segments"]) != entry["pieces"]:
            raise ValueError("invalid piece count")
        for part in tile["segments"]:
            for p in (part["a_mm"],part["b_mm"]):
                if len(p)!=2 or any(type(v) is not int or not 0 <= v <= width for v in p):
                    raise ValueError("invalid local coordinate")
        count += len(tile["segments"])
    if count != manifest["piece_count"]:
        raise ValueError("invalid manifest count")
    if {p.name for p in out.iterdir()} != {"manifest.json"} | {e["file"] for e in manifest["tiles"]}:
        raise ValueError("unexpected package entries")
    return {"tiles":len(seen),"pieces":count,"bytes":sum(e["bytes"] for e in manifest["tiles"]),
            "manifest_sha256":digest(raw)}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("graph",type=Path)
    p.add_argument("out",type=Path)
    p.add_argument("--tile-m",type=int,default=256)
    a=p.parse_args()
    publish(json.loads(a.graph.read_bytes()), a.out, a.tile_m)
    print(json.dumps(verify(a.out),sort_keys=True))

if __name__=="__main__":
    main()
