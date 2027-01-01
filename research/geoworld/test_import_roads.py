import unittest
from import_roads import build, encode, intersects, mesh_obj

BOX=(-80.847,35.225,-80.839,35.231)
FIXTURE=b'''<osm>
<node id="1" lon="-80.844" lat="35.228"/>
<node id="2" lon="-80.843" lat="35.228"/>
<node id="3" lon="-80.843" lat="35.229"/>
<way id="10"><nd ref="1"/><nd ref="2"/><nd ref="3"/><tag k="highway" v="residential"/><tag k="oneway" v="-1"/></way>
<way id="11"><nd ref="1"/><nd ref="3"/><tag k="highway" v="footway"/></way>
</osm>'''

class TestRoads(unittest.TestCase):
    def test_graph(self):
        g=build(FIXTURE,BOX)
        self.assertEqual(len(g["segments"]),2)
        self.assertEqual(len(g["nodes_xz_m"]),3)
        self.assertEqual(g["segments"][0]["b"],g["segments"][1]["a"])
        self.assertEqual(g["segments"][0]["direction"],"reverse")
    def test_units(self):
        g=build(FIXTURE,BOX)
        self.assertAlmostEqual(g["segments"][0]["length_m"],90.8,delta=1)
        self.assertAlmostEqual(g["segments"][1]["length_m"],111.2,delta=1)
        self.assertLess(g["nodes_xz_m"]["3"][1],g["nodes_xz_m"]["2"][1])
    def test_mesh(self):
        m=mesh_obj(build(FIXTURE,BOX)).decode().splitlines()
        self.assertEqual(sum(x.startswith("v ") for x in m),8)
        self.assertEqual(sum(x.startswith("f ") for x in m),4)
    def test_determinism(self):
        self.assertEqual(encode(build(FIXTURE,BOX)),encode(build(FIXTURE,BOX)))
    def test_missing(self):
        g=build(FIXTURE.replace(b'<nd ref="3"/>',b'<nd ref="99"/>'),BOX)
        self.assertEqual(g["diagnostics"]["missing_reference_pairs"],1)
    def test_crossing(self):
        self.assertTrue(intersects((-80.9,35.228),(-80.8,35.228),BOX))
        self.assertFalse(intersects((-80.9,35.24),(-80.8,35.24),BOX))
    def test_bad_xml(self):
        with self.assertRaises(ValueError):
            build(b"<!DOCTYPE osm><osm/>",BOX)
    def test_invalid_bounds(self):
        with self.assertRaises(ValueError):
            build(FIXTURE,(-180,-90,180,90))
    def test_duplicates(self):
        with self.assertRaises(ValueError):
            build(FIXTURE.replace(b'<node id="2"',b'<node id="1"'),BOX)

if __name__=="__main__":
    unittest.main()
