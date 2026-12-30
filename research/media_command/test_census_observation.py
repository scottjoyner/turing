import json
import unittest
from unittest.mock import Mock

from census_observation import observe_fixture, digest, canonical, MAX_ARTIFACT

ART = b'original synthetic artifact'
PIN = digest(ART)
def result(**changes):
    row = dict(schema='mc-native-prerender-result-v1', intent_sha256='1'*64,
        job='2'*64, source_sha256='3'*64, artifact_sha256=PIN,
        artifact_bytes=len(ART), manifest_sha256='4'*64, candidate_id='5'*64,
        publication='HOLD')
    row.update(changes)
    return canonical(row)


RESULT = digest(result())


def report(n, path='not-read.png'):
    return json.dumps(dict(out=path, frames=[dict(index=i, time_s=i/30,
        end_s=(i+1)/30, tile=[0, 0, 1, 1]) for i in range(n)])).encode()


class ObservationTests(unittest.TestCase):
    def call(self, observer, **kw):
        args = dict(artifact=ART, result=result(), artifact_pin=PIN, result_pin=RESULT,
                    expected_frames=3, observer=observer)
        args.update(kw)
        return observe_fixture(**args)

    def test_exact_immutable_callback_and_hashes(self):
        for n in (1, 3, 30):
            callback = Mock(return_value=report(n))
            r = self.call(callback, expected_frames=n)
            callback.assert_called_once_with(ART)
            self.assertIs(callback.call_args.args[0], ART)
            e = json.loads(r.evidence)
            self.assertEqual((e['artifact_sha256'], e['result_sha256'],
                e['report_sha256'], e['proposal_sha256']),
                (PIN, RESULT, digest(r.report), digest(r.proposal)))
            self.assertEqual(json.loads(r.proposal)['indices'], list(range(n)))
            self.assertEqual(e['decoder_execution'], 'NOT_ESTABLISHED')
            self.assertEqual(e['publication'], 'HOLD')
            self.assertFalse(any(e[k] for k in ('execution_authorized',
                'verdict_reuse_authorized', 'playback_authorized')))

    def test_preflight_never_invokes_observer(self):
        for change in (dict(artifact=b''), dict(artifact=bytearray(ART)),
                       dict(artifact=b'x'*(MAX_ARTIFACT+1)), dict(artifact=b'other'),
                       dict(artifact_pin='0'*64), dict(result_pin='bad'),
                       dict(expected_frames=True), dict(expected_frames=31)):
            callback = Mock()
            with self.subTest(field=next(iter(change))), self.assertRaises(ValueError):
                self.call(callback, **change)
            callback.assert_not_called()

    def test_rehashed_result_join_and_noncanonical_refused(self):
        for raw in (result(artifact_sha256='b'*64), result(artifact_bytes=1),
                    result(artifact_bytes=True), result(publication='OPEN'),
                    result(extra=1), result(job='wrong'), result()+b'\n',
                    result().replace(b'"publication":"HOLD"', b'"publication":"HOLD","publication":"HOLD"')):
            callback = Mock()
            with self.subTest(raw=raw[:40]), self.assertRaises(ValueError):
                self.call(callback, result=raw, result_pin=digest(raw))
            callback.assert_not_called()
        callback = Mock()
        with self.assertRaises(ValueError):
            self.call(callback, result_pin='b'*64)
        callback.assert_not_called()

    def test_bad_reports_and_callback_failure_no_receipt(self):
        for raw in (b'', b'{}', report(2), bytearray(report(3))):
            with self.subTest(kind=type(raw).__name__), self.assertRaises(ValueError):
                self.call(Mock(return_value=raw))
        with self.assertRaises(RuntimeError):
            self.call(Mock(side_effect=RuntimeError('fixture failed')))

    def test_exact_report_identity_even_when_proposal_same(self):
        first = self.call(Mock(return_value=report(3, 'one.png')))
        second = self.call(Mock(return_value=report(3, 'two.png')))
        self.assertEqual(first.proposal, second.proposal)
        self.assertNotEqual(first.evidence, second.evidence)
        self.assertEqual(first, self.call(Mock(return_value=first.report)))

    def test_changed_result_scope_changes_proposal_and_evidence(self):
        callback = Mock(return_value=report(3))
        a = self.call(callback)
        raw = result(job='b'*64)
        b = self.call(callback, result=raw, result_pin=digest(raw))
        self.assertNotEqual(a.proposal, b.proposal)
        self.assertNotEqual(a.evidence, b.evidence)
        self.assertEqual(a.report, b.report)


if __name__ == '__main__':
    unittest.main()
