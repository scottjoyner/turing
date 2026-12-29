import hashlib,json,subprocess,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from ingest import qualify
from calibration import verify_bundle,calibrated_envelope,sha
def pack(v): return json.dumps(v,sort_keys=True).encode()
class Calibration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory();cls.root=Path(cls.tmp.name);cls.src=cls.root/'fixture.mp4';cls.out=cls.root/'out'
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=30','-frames:v','32','-threads','1','-c:v','mpeg4','-q:v','3',str(cls.src)],check=True,timeout=15)
        cls.before=cls.src.read_bytes();qualify(cls.src,cls.out)
        cls.receipt=(cls.out/'receipt.json').read_bytes();cls.expected=sha(cls.receipt)
        cls.cal={'version':'turing/raster-calibration/v1','source_sha256':sha(cls.before),'width':96,'height':64,'model':'rectified-pinhole','pixel_centers':'integer','fx':120,'fy':100,'cx':47.5,'cy':31.5}
    @classmethod
    def tearDownClass(cls): cls.tmp.cleanup()
    def envelope(self,c=None):
        b=pack(self.cal if c is None else c);return calibrated_envelope(self.out,self.expected,b,sha(b))
    def test_verified_generated_bundle_and_exact_transform(self):
        b=verify_bundle(self.out,self.expected);self.assertEqual(len(b['frames']),4);self.assertEqual(b['source_sha256'],sha(self.before))
        e=self.envelope();self.assertEqual(e['rgb_intrinsics'],{'fx':80,'fy':100,'cx':31.5,'cy':31.5})
        self.assertEqual(e['depth'],'NOT_ESTIMATED');self.assertEqual(e['pose'],'NOT_ESTIMATED')
        self.assertEqual(e['calibration_status'],'SUPPLIED_PINNED_NOT_METROLOGY_VERIFIED')
        for x,y,z in [(-2,1,4),(0,0,2),(3,-4,7),(1,2,9)]:
            old=(120*x/z+47.5,100*y/z+31.5);new=(80*x/z+31.5,100*y/z+31.5)
            for a,b,s in zip(old,new,[64/96,1]):self.assertAlmostEqual((a+0.5)*s-0.5,b,places=12)
        self.assertEqual(self.src.read_bytes(),self.before)
        print('SYNTHETIC: four source-bound frames, eight coordinate checks, no depth or pose')
    def test_independent_digest_and_every_payload_refusal(self):
        with self.assertRaisesRegex(ValueError,'receipt digest'):verify_bundle(self.out,'f'*64)
        for name in ['source.snapshot','frames.rgb','receipt.json']:
            p=self.out/name;original=p.read_bytes();bad=bytearray(original);bad[len(bad)//2]^=1;p.write_bytes(bad)
            try:
                with self.assertRaises(ValueError):verify_bundle(self.out,self.expected)
            finally:p.write_bytes(original)
        # An internally inconsistent frame digest is rejected even with a freshly pinned receipt.
        r=json.loads(self.receipt);r['extraction']['frames'][1]['sha256']='f'*64;p=self.out/'receipt.json';b=pack(r);p.write_bytes(b)
        try:
            with self.assertRaisesRegex(ValueError,'individual frame digest'):verify_bundle(self.out,sha(b))
        finally:p.write_bytes(self.receipt)
        self.assertEqual(verify_bundle(self.out,self.expected)['source_sha256'],sha(self.before))
    def test_calibration_never_inferred_or_silently_rebound(self):
        b=pack(self.cal)
        with self.assertRaisesRegex(ValueError,'calibration digest'):calibrated_envelope(self.out,self.expected,b,'0'*64)
        for k,v in [('source_sha256','f'*64),('width',95),('model','fisheye'),('pixel_centers','corner'),('fx',0),('fy',True),('cx',float('inf'))]:
            with self.subTest(k=k),self.assertRaises(ValueError):self.envelope({**self.cal,k:v})
        duplicate=b'{"version":"a","version":"b"}'
        with self.assertRaisesRegex(ValueError,'duplicate JSON'):calibrated_envelope(self.out,self.expected,duplicate,sha(duplicate))
    def test_symlink_and_guard_refusal_before_payload(self):
        p=self.out/'frames.rgb';q=self.out/'saved.rgb';p.rename(q);p.symlink_to(q)
        try:
            with self.assertRaises(OSError):verify_bundle(self.out,self.expected)
        finally:p.unlink();q.rename(p)
        with self.assertRaisesRegex(ValueError,'NAS mode required'):verify_bundle('/nas/nonexistent',self.expected)
        with patch('calibration.source_guard',side_effect=ValueError('I/O admission HOLD')),patch('calibration.read_at') as read:
            with self.assertRaisesRegex(ValueError,'I/O admission HOLD'):verify_bundle('/nas/nonexistent',self.expected,True)
            read.assert_not_called()
if __name__=='__main__':unittest.main()
