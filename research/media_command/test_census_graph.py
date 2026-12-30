import json
import unittest
from dataclasses import replace

from census_graph import (ROLES, DEPENDENCIES, MAX_GRAPH, project_graph,
                          compare_graphs)
from census_observation import observe_fixture, canonical, digest
from census_replay import replay_observation
from test_census_observation import ART, report, result


def fixture(n=3, path='one.png', artifact=ART, **changes):
    raw = result(artifact_sha256=digest(artifact), artifact_bytes=len(artifact), **changes)
    scope = dict(artifact_pin=digest(artifact), result_pin=digest(raw), expected_frames=n)
    obs = observe_fixture(artifact, raw, **scope, observer=lambda _: report(n,path))
    return artifact, raw, obs, dict(scope, evidence_pin=digest(obs.evidence))


def graph(f):
    return project_graph(*f[:3], **f[3])


def diff(a,b,**kw):
    pins = dict(before_pin=digest(a), after_pin=digest(b)); pins.update(kw)
    return json.loads(compare_graphs(a,b,**pins))


class GraphTests(unittest.TestCase):
    def test_projection_exact_roles_and_links(self):
        for n in (1,3,30):
            f = fixture(n); a, r, o, scope = f
            g = graph(f); model = json.loads(g)
            self.assertEqual(g, graph(f))
            replay = replay_observation(a,r,o,**scope)
            self.assertEqual(model['nodes'], dict(zip(ROLES,map(digest,(a,r,o.report,o.proposal,o.evidence,replay)))))
            self.assertEqual(model['dependencies'], [list(e) for e in DEPENDENCIES])
            self.assertEqual(model['publication'],'HOLD')
            self.assertFalse(model['verdict_reuse_authorized'])

    def test_report_change_preserves_proposal_identity(self):
        a,b = graph(fixture()),graph(fixture(path='two.png'))
        d = diff(a,b)
        self.assertEqual(d['changed'], ['report','evidence','replay'])
        self.assertEqual(d['affected'],d['changed'])
        self.assertEqual(d['unaffected'],['artifact','result','proposal'])
        self.assertFalse(d['verdict_reuse_authorized'])

    def test_result_and_artifact_changes(self):
        a = graph(fixture())
        d = diff(a,graph(fixture(job='b'*64)))
        self.assertEqual(d['changed'],['result','proposal','evidence','replay'])
        self.assertEqual(d['unaffected'],['artifact','report'])
        d = diff(a,graph(fixture(artifact=b'other synthetic bytes')))
        self.assertEqual(d['changed'],['artifact','result','proposal','evidence','replay'])
        self.assertEqual(d['unaffected'],['report'])

    def test_identical_graph_no_affected_roles(self):
        a = graph(fixture()); d = diff(a,a)
        self.assertEqual(d['changed'],[]); self.assertEqual(d['affected'],[])
        self.assertEqual(d['unaffected'],list(ROLES))
        self.assertFalse(any(d[k] for k in ('execution_authorized','verdict_reuse_authorized','playback_authorized')))

    def test_dependency_closure_even_if_downstream_digests_unchanged(self):
        # Deliberately construct structurally valid graph claims to exercise
        # comparison semantics; this does not establish evidence authenticity.
        a = graph(fixture()); m = json.loads(a)
        for role, expected in [('artifact',['artifact','result','proposal','evidence','replay']),
                               ('report',['report','evidence','replay']),
                               ('proposal',['proposal','evidence','replay'])]:
            b = canonical(m | dict(nodes=m['nodes']|{role:'f'*64}))
            d = diff(a,b)
            self.assertEqual(d['changed'],[role]); self.assertEqual(d['affected'],expected)

    def test_malformed_or_rehashed_topology_refused(self):
        a = graph(fixture()); m = json.loads(a)
        for b in (b'',b'x'*(MAX_GRAPH+1),bytearray(a),b'[]',b'\xff',a+b'\n',
                  canonical(m|dict(publication='OPEN')),canonical(m|dict(verdict_reuse_authorized=True)),
                  canonical(m|dict(dependencies=[])),canonical(m|dict(dependencies=m['dependencies'][::-1])),
                  canonical(m|dict(nodes=m['nodes']|{'extra':'a'*64})),
                  canonical(m|dict(nodes=m['nodes']|{'artifact':'A'*64})),
                  canonical(m|dict(nodes={k:v for k,v in m['nodes'].items() if k!='report'})),
                  a.replace(b'"publication":"HOLD"',b'"publication":"HOLD","publication":"HOLD"')):
            with self.subTest(raw=bytes(b)[:40]), self.assertRaises(ValueError): diff(a,b)
        for pins in (dict(before_pin='0'*64),dict(after_pin='bad')):
            with self.assertRaises(ValueError): diff(a,a,**pins)

    def test_projection_refuses_inconsistent_observation(self):
        a,r,o,s = fixture()
        for obs in (replace(o,report=report(2)),replace(o,proposal=b'{}'),replace(o,evidence=o.evidence+b'\n')):
            with self.assertRaises(ValueError): project_graph(a,r,obs,**s)
        with self.assertRaises(ValueError): project_graph(a,r,o,**(s|dict(evidence_pin='0'*64)))


if __name__ == '__main__':
    unittest.main()
