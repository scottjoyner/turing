import tempfile, unittest, subprocess
from pathlib import Path
from ingest import qualify,stage_source,extract,MAX_BYTES
class Provenance(unittest.TestCase):
    def test_real_decoder_determinism_on_generated_fixture(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);src=p/'fixture.mp4'
            subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=30','-frames:v','32','-threads','1','-c:v','mpeg4','-q:v','3',str(src)],check=True,timeout=15)
            before=src.read_bytes();r=qualify(src,p/'out')
            self.assertEqual(src.read_bytes(),before)
            self.assertTrue(r['repeat_exact'])
            self.assertEqual([f['decode_index'] for f in r['extraction']['frames']],[0,8,16,24])
            self.assertEqual(r['extraction']['rgb_bytes'],49152)
            self.assertEqual(len(set(f['sha256'] for f in r['extraction']['frames'])),4)
            self.assertEqual(r['calibration'],'UNAVAILABLE')
            self.assertEqual(r['depth'],'NOT_ESTIMATED')
            with self.assertRaises(FileExistsError):qualify(src,p/'out')
            print('SYNTHETIC',r['extraction']['rgb_bytes'],'bytes, four exact frames, source unchanged')
    def test_refuses_nonvideo_and_oversized_or_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);bad=p/'bad.mp4';bad.write_bytes(b'not video')
            with self.assertRaises(ValueError):qualify(bad,p/'badout')
            huge=p/'huge';huge.touch()
            with huge.open('r+b') as f:f.truncate(MAX_BYTES+1)
            with self.assertRaises(ValueError):stage_source(huge,p/'stage')
            link=p/'link';link.symlink_to(bad)
            with self.assertRaises(OSError):stage_source(link,p/'stage2')
    def test_nas_mode_cannot_be_omitted(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaisesRegex(ValueError,'NAS mode required'):
                qualify('/nas/nonexistent-pilot.mp4',Path(d)/'out')
            with self.assertRaisesRegex(ValueError,'NAS mode required'):
                qualify(Path(d)/'fixture.mp4','/nas/nonexistent-pilot-output')
if __name__=='__main__':unittest.main()
