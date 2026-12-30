import json
import unittest
from dataclasses import replace
from unittest.mock import patch

from census_observation import Observation, canonical, digest, observe_fixture
from census_replay import MAX_EVIDENCE, MAX_PROPOSAL, replay_observation
from bloodshot_census import MAX_REPORT
from test_census_observation import ART, PIN, RESULT, report, result


class ReplayTests(unittest.TestCase):
    def fixture(self, n=3, path='one.png'):
        return observe_fixture(ART, result(), artifact_pin=PIN, result_pin=RESULT,
            expected_frames=n, observer=lambda _: report(n, path))

    def replay(self, obs, **changes):
        args = dict(artifact=ART, result=result(), observation=obs, artifact_pin=PIN,
                    result_pin=RESULT, evidence_pin=digest(obs.evidence), expected_frames=3)
        args.update(changes)
        return replay_observation(**args)

    def test_exact_deterministic_replay(self):
        for n in (1, 3, 30):
            with self.subTest(n=n):
                obs = self.fixture(n)
                raw = self.replay(obs, expected_frames=n)
                self.assertEqual(raw, self.replay(obs, expected_frames=n))
                model = json.loads(raw)
                self.assertEqual((model['evidence_sha256'], model['report_sha256'],
                    model['proposal_sha256'], model['frames']),
                    (digest(obs.evidence), digest(obs.report), digest(obs.proposal), n))
                self.assertEqual(model['historical_decoder_execution'], 'NOT_ESTABLISHED')
                self.assertEqual(model['publication'], 'HOLD')
                self.assertFalse(any(model[k] for k in ('execution_authorized',
                    'verdict_reuse_authorized', 'playback_authorized')))

    def test_report_and_proposal_substitution(self):
        obs = self.fixture()
        alternate = self.fixture(path='two.png')
        self.assertEqual(obs.proposal, alternate.proposal)
        for change in (dict(report=alternate.report), dict(proposal=obs.proposal+b'\n'),
                       dict(report=report(2)), dict(proposal=b'{}')):
            with self.subTest(change=next(iter(change))), self.assertRaises(ValueError):
                self.replay(replace(obs, **change), evidence_pin=digest(obs.evidence))

    def test_rehashed_envelope_changes_refused(self):
        obs = self.fixture()
        original = json.loads(obs.evidence)
        for change in (dict(publication='OPEN'), dict(decoder_execution='PASS'),
                       dict(verdict_reuse_authorized=True), dict(frames=2),
                       dict(report_sha256='0'*64), dict(extra=True)):
            bad = replace(obs, evidence=canonical(original | change))
            with self.subTest(change=next(iter(change))), self.assertRaisesRegex(ValueError,'reconstruction'):
                self.replay(bad)
        with self.assertRaisesRegex(ValueError,'reconstruction'):
            self.replay(replace(obs,evidence=obs.evidence+b'\n'))

    def test_independent_scope_refusals(self):
        obs = self.fixture()
        other = result(job='b'*64)
        for change in (dict(artifact=b'other'), dict(artifact_pin='b'*64),
                       dict(result=other,result_pin=digest(other)), dict(result_pin='b'*64),
                       dict(expected_frames=2), dict(evidence_pin='b'*64), dict(evidence_pin='bad')):
            with self.subTest(change=next(iter(change))), self.assertRaises(ValueError):
                self.replay(obs, **change)

    def test_bounds_before_reconstruction(self):
        obs = self.fixture()
        for field,limit in (('report',MAX_REPORT),('proposal',MAX_PROPOSAL),('evidence',MAX_EVIDENCE)):
            for value in (b'', b'x'*(limit+1), bytearray(b'x')):
                with self.subTest(field=field,length=len(value)), patch('census_replay.observe_fixture') as reconstruct:
                    bad = replace(obs, **{field:value})
                    with self.assertRaises(ValueError):
                        self.replay(bad, evidence_pin=digest(obs.evidence))
                    reconstruct.assert_not_called()
        with patch('census_replay.observe_fixture') as reconstruct:
            with self.assertRaisesRegex(ValueError,'typed'):
                self.replay(obs, observation=(obs.report,obs.proposal,obs.evidence))
            reconstruct.assert_not_called()

    def test_distinct_reports_distinct_replay_identity(self):
        a,b = self.fixture(path='one.png'),self.fixture(path='two.png')
        self.assertEqual(a.proposal,b.proposal)
        self.assertNotEqual(self.replay(a),self.replay(b))
        # A fully replaced but independently unpinned envelope is not accepted.
        with self.assertRaisesRegex(ValueError,'pin mismatch'):
            self.replay(b,evidence_pin=digest(a.evidence))


if __name__ == '__main__':
    unittest.main()
