import os, math, tempfile, unittest
from pathlib import Path
from PIL import Image
from terrain_roads import ecef, local, pixel, decode, DEM, grade, mesh, road_mesh
from test_import_roads import BOX, FIXTURE

class Constant:
    sources=[]
    def sample(self,lon,lat): return 230+(lat-35.228)*1000

class Tests(unittest.TestCase):
    def test_ecef_equator(self):
        self.assertEqual(ecef(0,0),(6378137.,0.,0.))
    def test_axes(self):
        self.assertEqual(local(-80,35,(-80,35)),(0.,0.))
        self.assertGreater(local(-79.999,35,(-80,35))[0],90)
        self.assertLess(local(-80,35.001,(-80,35))[1],-110)
    def test_pixel(self):
        self.assertEqual(pixel(0,0,0),(127.5,127.5))
        with self.assertRaises(ValueError): pixel(0,90,14)
    def test_decode(self):
        self.assertEqual(decode((128,10,128)),10.5)
    def test_bilinear_across_tiles(self):
        with tempfile.TemporaryDirectory() as d:
            for x in range(2):
                for y in range(2):
                    Image.new("RGB",(256,256),(128,10*x+20*y,0)).save(Path(d)/f"1_{x}_{y}.png")
            self.assertEqual(DEM(d,1).sample(0,0),15)
    def test_missing(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError): DEM(d).sample(0,0)
    def test_geometry(self):
        w=grade(FIXTURE,BOX,Constant())
        self.assertEqual(len(w["roads"]),2)
        self.assertEqual(w["roads"][0]["samples_xyz_m"][-1],w["roads"][1]["samples_xyz_m"][0])
        self.assertEqual(sum(l.startswith(b"f ") for l in mesh(w).splitlines()),8192)
        self.assertTrue(road_mesh(w).startswith(b"# provisional"))
    def test_bridge(self):
        raw=FIXTURE.replace(b'<tag k="oneway"',b'<tag k="bridge" v="yes"/><tag k="oneway"')
        w=grade(raw,BOX,Constant())
        self.assertEqual(len(w["roads"]),0)
        self.assertEqual(len(w["withheld_grade_separated"]),2)
    def test_real(self):
        root=os.environ.get("GEOWORLD_DEM")
        raw=os.environ.get("GEOWORLD_OSM")
        if not root or not raw: self.skipTest("real data not supplied")
        w=grade(Path(raw).read_bytes(),BOX,DEM(root))
        self.assertEqual(len(w["roads"])+len(w["withheld_grade_separated"]),1294)
        self.assertEqual(len(w["roads"]),1241)
        endpoints={}
        for r in w["roads"]:
            for n,p in ((r["a"],r["samples_xyz_m"][0]),(r["b"],r["samples_xyz_m"][-1])):
                self.assertEqual(endpoints.setdefault(n,p),p)
        self.assertTrue(all(math.isfinite(x) for p in w["terrain"]["vertices_xyz_m"] for x in p))

if __name__=="__main__": unittest.main()
