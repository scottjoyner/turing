import copy
import json
import unittest
from bloodshot_census import normalize_frames_report, MAX_REPORT

PIN = 'a'*64


def report(n):
    return {'out': '/nonexistent/contact.png', 'frames': [
        {'index': i, 'time_s': i/30, 'end_s': (i+1)/30, 'tile': [i*32, 0, 32, 32]}
        for i in range(n)]}


def wire(value):
    return json.dumps(value, separators=(',', ':')).encode('utf-8')


class CensusTests(unittest.TestCase):
    def check(self, raw, n=3, pin=PIN):
        return normalize_frames_report(raw, result_pin=pin, expected_frames=n)

    def test_exact_canonical_proposal(self):
        for n in (1, 3, 30):
            with self.subTest(n=n):
                self.assertEqual(self.check(wire(report(n)), n), json.dumps(
                    dict(fps=30, indices=list(range(n)), result_sha256=PIN, schema='mc-frame-census-v1'),
                    sort_keys=True, separators=(',', ':')).encode('ascii'))

    def test_six_decimal_times(self):
        r = report(30)
        for f in r['frames']:
            for k in ('time_s', 'end_s'):
                f[k] = round(f[k], 6)
        self.assertEqual(self.check(wire(r), 30), self.check(wire(report(30)), 30))

    def test_order_census_and_timing(self):
        for mode in ('missing', 'repeat', 'swap', 'extra', 'index_bool', 'late', 'wrong_end', 'negative', 'time_bool'):
            r = report(3); f = r['frames']
            if mode == 'missing': f.pop()
            if mode == 'repeat': f[1] = copy.deepcopy(f[0])
            if mode == 'swap': f[0], f[1] = f[1], f[0]
            if mode == 'extra': f.append(copy.deepcopy(f[-1]))
            if mode == 'index_bool': f[1]['index'] = True
            if mode == 'late': f[1]['time_s'] += .001
            if mode == 'wrong_end': f[1]['end_s'] = f[1]['time_s']
            if mode == 'negative': f[0]['time_s'] = -.0000001
            if mode == 'time_bool': f[0]['time_s'] = False
            with self.subTest(mode=mode), self.assertRaises(ValueError): self.check(wire(r))

    def test_not_a_partial_or_audio_report(self):
        for key, value in (('around', 1), ('span', 2), ('step', 1), ('publication', 'OPEN')):
            with self.subTest(key=key), self.assertRaises(ValueError): self.check(wire(report(3)|{key:value}))
        for key, value in (('peak', .5), ('extra', 1), ('tile', [0,0,0,2]), ('tile', [0,0,True,2]), ('tile', [-1,0,2,2]), ('tile', [0,0,2]), ('tile', [0,0,2**31,2])):
            r = report(3); r['frames'][0][key] = value
            with self.subTest(key=key,value=value), self.assertRaises(ValueError): self.check(wire(r))

    def test_malformed_and_bounds(self):
        raw = wire(report(3))
        for value in (b'', b'x'* (MAX_REPORT+1), b'\xff', b'[]', b'null', b'{' + raw[1:]+b'{}',
                      raw.replace(b'"index":0', b'"index":0,"index":0'),
                      raw.replace(b'"time_s":0.0', b'"time_s":NaN'),
                      raw.replace(b'"time_s":0.0', b'"time_s":1e999'),
                      b'['*2000+b']'*2000, bytearray(raw)):
            with self.subTest(value=bytes(value)[:40]), self.assertRaises(ValueError): self.check(value)

    def test_scope_validation(self):
        for n in (0,31,True,3.0):
            with self.subTest(n=n), self.assertRaises(ValueError): self.check(wire(report(3)), n)
        for pin in ('A'*64, PIN+'\n', 'a'*63, None):
            with self.subTest(pin=pin), self.assertRaises(ValueError): self.check(wire(report(3)), pin=pin)

    def test_output_path_is_only_metadata(self):
        r = report(3); r['out'] = '/does/not/exist.png'
        self.assertEqual(self.check(wire(r)), self.check(wire(report(3))))
        self.assertNotIn(b'out', self.check(wire(r)))


if __name__ == '__main__':
    unittest.main()
