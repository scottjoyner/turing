"""GEO-002: deterministic bounded road-centerline tiling in the GEO-001 local frame."""
import hashlib
import json
import math
from fractions import Fraction as F


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()


def tile_graph(graph, tile_m=256, max_candidates=100_000):
    if graph.get("schema") != "turing.geoworld.road-graph.v0":
        raise ValueError("unsupported graph")
    if type(tile_m) is not int or not 1 <= tile_m <= 4096:
        raise ValueError("invalid tile width")
    if type(max_candidates) is not int or not 1 <= max_candidates <= 1_000_000:
        raise ValueError("invalid candidate budget")
    width = tile_m * 1000
    def point(node):
        p = graph["nodes_xz_m"][str(node)]
        if len(p) != 2 or not all(type(x) in (int, float) and math.isfinite(x) and abs(x) <= 100_000 for x in p):
            raise ValueError("invalid local point")
        return tuple(round(x * 1000) for x in p)
    tiles = {}
    seen = set()
    candidates = 0
    for s in sorted(graph["segments"], key=lambda s: s["id"]):
        sid = s["id"]
        if sid in seen:
            raise ValueError("duplicate segment")
        seen.add(sid)
        a, b = point(s["a"]), point(s["b"])
        d = tuple(y - x for x, y in zip(a, b))
        if d == (0, 0):
            raise ValueError("degenerate segment")
        cuts = {F(0), F(1)}
        for x, y, delta in zip(a, b, d):
            if not delta:
                continue
            first = min(x, y) // width + 1
            stop = (max(x, y) - 1) // width + 1
            candidates += max(0, stop - first)
            if candidates > max_candidates:
                raise ValueError("candidate budget exceeded")
            cuts.update(F(k * width - x, delta) for k in range(first, stop))
        cuts = sorted(cuts)
        candidates += len(cuts) - 1
        if candidates > max_candidates:
            raise ValueError("candidate budget exceeded")
        for lo, hi in zip(cuts, cuts[1:]):
            mid = (lo + hi) / 2
            owner = tuple((x + delta * mid) // width for x, delta in zip(a, d))
            def local(t):
                return [round(x + delta * t) - k * width for x, delta, k in zip(a, d, owner)]
            key = f"{owner[0]}:{owner[1]}"
            tiles.setdefault(key, []).append({"segment_id": sid, "a_mm": local(lo), "b_mm": local(hi),
                "t0": [lo.numerator, lo.denominator], "t1": [hi.numerator, hi.denominator],
                "direction": s["direction"], "highway": s["highway"], "tags": s.get("tags", {})})
    return {"schema": "turing.geoworld.road-tiles.v0", "tile_width_mm": width,
            "source_graph_sha256": hashlib.sha256(canonical(graph)).hexdigest(),
            "attribution": graph["attribution"], "license": graph["license"], "frame": graph["frame"],
            "tiles": tiles}


def _fixture(a, b):
    return {"schema": "turing.geoworld.road-graph.v0", "nodes_xz_m": {"1": a, "2": b},
            "segments": [{"id": "10:0", "a": 1, "b": 2, "direction": "both", "highway": "residential"}],
            "attribution": "fixture", "license": "fixture", "frame": {}}


if __name__ == "__main__":
    import unittest

    class TileTests(unittest.TestCase):
        def test_crossing(self):
            t = tile_graph(_fixture([-128, 0], [384, 0]))["tiles"]
            self.assertEqual(set(t), {"-1:0", "0:0", "1:0"})
            self.assertEqual(t["-1:0"][0]["b_mm"], [256000, 0])
            self.assertEqual(t["0:0"][0]["a_mm"], [0, 0])
        def test_reverse(self):
            t = tile_graph(_fixture([384, 0], [-128, 0]))["tiles"]
            self.assertEqual(t["0:0"][0]["a_mm"], [256000, 0])
            self.assertEqual(t["0:0"][0]["b_mm"], [0, 0])
        def test_corner(self):
            t = tile_graph(_fixture([0, 0], [512, 512]))["tiles"]
            self.assertEqual(set(t), {"0:0", "1:1"})
        def test_boundary_owner(self):
            self.assertEqual(set(tile_graph(_fixture([256, -10], [256, 10]))["tiles"]), {"1:-1", "1:0"})
        def test_partition(self):
            parts = [p for v in tile_graph(_fixture([-999, 44], [751, -355]))["tiles"].values() for p in v]
            intervals = sorted((F(*p["t0"]), F(*p["t1"])) for p in parts)
            self.assertEqual(intervals[0][0], 0)
            self.assertEqual(intervals[-1][1], 1)
            self.assertTrue(all(a[1] == b[0] for a, b in zip(intervals, intervals[1:])))
        def test_replay(self):
            g = _fixture([-1, 0], [800, 20])
            self.assertEqual(canonical(tile_graph(g)), canonical(tile_graph(g)))
        def test_budget(self):
            with self.assertRaises(ValueError):
                tile_graph(_fixture([0, 0], [1000, 0]), max_candidates=1)
        def test_degenerate(self):
            with self.assertRaises(ValueError):
                tile_graph(_fixture([0, 0], [0, 0]))
        def test_invalid_width(self):
            with self.assertRaises(ValueError):
                tile_graph(_fixture([0, 0], [1, 0]), tile_m=0)

    unittest.main()
