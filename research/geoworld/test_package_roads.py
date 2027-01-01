import json
from pathlib import Path
import tempfile
import unittest
from package_roads import publish, verify
from tile_roads import _fixture, canonical

class PackageTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.out=self.root/"package"
        self.g=_fixture([-128,0],[384,0])
        self.m=publish(self.g,self.out)
    def test_verify(self):
        self.assertEqual(verify(self.out)["tiles"],3)
        self.assertEqual(verify(self.out)["pieces"],3)
    def test_replay(self):
        other=self.root/"other"
        publish(self.g,other)
        self.assertEqual(verify(self.out),verify(other))
        for p in self.out.iterdir():
            self.assertEqual(p.read_bytes(),(other/p.name).read_bytes())
    def test_tamper(self):
        p=self.out/self.m["tiles"][0]["file"]
        p.write_bytes(p.read_bytes()+b" ")
        with self.assertRaises(ValueError): verify(self.out)
    def test_missing(self):
        (self.out/self.m["tiles"][0]["file"]).unlink()
        with self.assertRaises(FileNotFoundError): verify(self.out)
    def test_unsafe_path(self):
        self.m["tiles"][0]["file"]="../other.json"
        (self.out/"manifest.json").write_bytes(canonical(self.m))
        with self.assertRaises(ValueError): verify(self.out)
    def test_duplicate(self):
        self.m["tiles"].append(self.m["tiles"][0])
        (self.out/"manifest.json").write_bytes(canonical(self.m))
        with self.assertRaises(ValueError): verify(self.out)
    def test_existing(self):
        with self.assertRaises(FileExistsError): publish(self.g,self.out)
    def test_extra(self):
        (self.out/"unexpected").touch()
        with self.assertRaises(ValueError): verify(self.out)
