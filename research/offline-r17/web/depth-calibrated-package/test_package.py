import json,subprocess,tempfile,unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'depth-footage-provenance'))
from ingest import qualify
from calibration import sha
from package_depth import package_frame
def pack(v): return json.dumps(v,sort_keys=True).encode()
class Packaging(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory();cls.root=Path(cls.tmp.name);cls.src=cls.root/'fixture.mp4';cls.out=cls.root/'out'
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=30','-frames:v','32','-threads','1','-c:v','mpeg4','-q:v','3',str(cls.src)],check=True,timeout=15)
        cls.before=cls.src.read_bytes();r=qualify(cls.src,cls.out);cls.frames=r['extraction']['frames'];cls.receipt=sha((cls.out/'receipt.json').read_bytes())
        cls.cal=pack({'version':'turing/raster-calibration/v1','source_sha256':sha(cls.before),'width':96,'height':64,'model':'rectified-pinhole','pixel_centers':'integer','fx':96,'fy':64,'cx':47.5,'cy':31.5})
        cls.poses=[[1,0,0,0,0,1,0,0,0,0,1,0],[0,-1,0,.25,1,0,0,-.25,0,0,1,.125],[1,0,0,-.25,0,1,0,.25,0,0,1,0],[0,1,0,0,-1,0,0,0,0,0,1,-.125]]
    @classmethod
    def tearDownClass(cls):cls.tmp.cleanup()
    def samples(self,i):
        d=[0]*4096
        for x,y,z in [(0,0,2),(31,31,2),(32,32,2),(63,63,2),(0,63,4),(63,0,4),(1,1,128)]:d[y*64+x]=z
        f=self.frames[i]
        return {'version':'turing/supplied-depth-pose/v1','receipt_sha256':self.receipt,'calibration_sha256':sha(self.cal),'frame_sha256':f['sha256'],'decode_index':f['decode_index'],'width':64,'height':64,'depth_model':'axial-camera-z','unit':'meter','pose_model':'camera-to-world-row-major-3x4','cell':.125,'depth':d,'pose':self.poses[i][:]}
    def package(self,s,real=False):
        b=pack(s);return package_frame(self.out,self.receipt,self.cal,sha(self.cal),b,sha(b),real=real)
    def test_cross_language_wire_and_wasm_projection(self):
        for i in range(4):
            b,r=self.package(self.samples(i));self.assertEqual((len(b),r['sequence'],r['nonzero_samples']),(16480,i+1,7));self.assertEqual(r['depth_pose_status'],'SUPPLIED_PINNED_NOT_ESTIMATOR_VERIFIED')
            self.assertEqual(self.package(self.samples(i)),(b,r))
            (self.root/f'frame-{i+1}.bin').write_bytes(b);(self.root/f'frame-{i+1}.json').write_bytes(pack(r))
        p=subprocess.run(['node',str(Path(__file__).with_name('oracle.mjs')),str(self.root)],capture_output=True,text=True,timeout=15)
        self.assertEqual(p.returncode,0,p.stderr);r=json.loads(p.stdout);self.assertEqual((r['frames'],r['wireParity'],r['analyticSamples'],r['accepted']),(4,4,28,24));print(p.stdout.strip())
        self.assertEqual(self.src.read_bytes(),self.before)
    def test_binding_and_convention_refusals(self):
        s=self.samples(0);b=pack(s)
        with self.assertRaisesRegex(ValueError,'samples digest'):package_frame(self.out,self.receipt,self.cal,sha(self.cal),b,'f'*64)
        for k,v in [('receipt_sha256','f'*64),('calibration_sha256','f'*64),('frame_sha256','f'*64),('decode_index',8),('width',63),('height',0),('unit','mm'),('depth_model','ray-range'),('pose_model','world-to-camera')]:
            with self.subTest(k=k),self.assertRaises(ValueError):self.package({**s,k:v})
        with self.assertRaisesRegex(ValueError,'real depth packaging HOLD'):self.package(s,True)
    def test_invalid_depth_pose_and_fp32(self):
        s=self.samples(0)
        for k,v in [('depth',[0]*4095),('depth',[-1]+[0]*4095),('depth',[True]+[0]*4095),('depth',[1e-100]+[0]*4095),('depth',[129]+[0]*4095),('depth',[float('inf')]+[0]*4095),('pose',[0]*12),('pose',[-1,0,0,0,0,1,0,0,0,0,1,0]),('pose',[1,1,0,0,0,1,0,0,0,0,1,0]),('cell',0)]:
            with self.subTest(k=k),self.assertRaises(ValueError):self.package({**s,k:v})
    def test_tampered_rgb_refuses_package(self):
        p=self.out/'frames.rgb';original=p.read_bytes();bad=bytearray(original);bad[0]^=1;p.write_bytes(bad)
        try:
            with self.assertRaisesRegex(ValueError,'RGB digest'):self.package(self.samples(0))
        finally:p.write_bytes(original)
        self.assertEqual(len(self.package(self.samples(0))[0]),16480)
if __name__=='__main__':unittest.main()
