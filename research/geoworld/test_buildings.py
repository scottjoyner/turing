import json,os,unittest
from pathlib import Path
from buildings import polygon,area2,cross,height,generate,obj
from terrain_roads import DEM
from test_import_roads import BOX
class BuildingsTests(unittest.TestCase):
    def test_concave(self):
        p,f=polygon([(0,0),(4,0),(4,4),(2,1),(0,4)])
        self.assertEqual(len(f),3)
        self.assertAlmostEqual(sum(cross(*(p[i] for i in a)) for a in f),area2(p))
    def test_clockwise(self):
        p,f=polygon([(0,0),(0,2),(2,2),(2,0)])
        self.assertGreater(area2(p),0)
        self.assertEqual(len(f),2)
    def test_bowtie(self):
        with self.assertRaises(ValueError):polygon([(0,0),(4,4),(0,4),(4,0)])
    def test_duplicate(self):
        with self.assertRaises(ValueError):polygon([(0,0),(4,0),(4,4),(4,0)])
    def test_collinear(self):
        p,f=polygon([(0,0),(2,0),(4,0),(4,4),(0,4)])
        self.assertEqual(len(p),4)
    def test_height(self):
        self.assertEqual(height({"height":"22 m","building:levels":"3"}),(22,"osm_height"))
        self.assertEqual(height({"building:levels":"4"}),(12.8,"levels_estimate"))
        self.assertEqual(height({"height":"NaN"}),(9.6,"default_estimate"))
    def real(self):
        root=os.environ.get("GEOWORLD_DEM");raw=os.environ.get("GEOWORLD_OSM");world=os.environ.get("GEOWORLD_GRADED")
        if not all((root,raw,world)):self.skipTest("real inputs absent")
        return Path(raw).read_bytes(),DEM(root),json.loads(Path(world).read_bytes())
    def test_actual_mesh(self):
        raw,dem,w=self.real();b=generate(raw,BOX,dem,w)
        self.assertEqual(len(b["buildings"]),89)
        self.assertEqual(len(b["withheld"]),45)
        self.assertEqual(sum(len(x["triangles"]) for x in b["buildings"]),3984)
        for x in b["buildings"]:
            v=x["vertices_xyz_m"];n=len(v)//2
            self.assertGreaterEqual(n,3)
            self.assertTrue(all(abs(v[i+n][1]-v[i][1]-x["height_m"])<.002 for i in range(n)))
            edges={}
            for f in x["triangles"]:
                self.assertEqual(len(set(f)),3);self.assertTrue(all(0<=i<len(v) for i in f))
                for a,c in zip(f,f[1:]+f[:1]):edges[tuple(sorted((a,c)))]=edges.get(tuple(sorted((a,c))),0)+1
            self.assertTrue(all(c==2 for c in edges.values()))
        self.assertEqual(obj(b),obj(generate(raw,BOX,dem,w)))
    def test_source_mismatch(self):
        raw,dem,w=self.real();w["source_osm_sha256"]="0"*64
        with self.assertRaises(ValueError):generate(raw,BOX,dem,w)
