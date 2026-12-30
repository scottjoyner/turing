"""Portable graph projection of replay-checked fixture evidence; no graph I/O."""
import json
import re

from census_observation import canonical, digest
from census_replay import replay_observation
from bloodshot_census import _unique, _constant

# Role-qualified identities prevent same-content bytes from conflating node roles.
ROLES = ('artifact', 'result', 'report', 'proposal', 'evidence', 'replay')
DEPENDENCIES = (
    ('result', 'artifact'), ('proposal', 'result'),
    ('evidence', 'artifact'), ('evidence', 'result'),
    ('evidence', 'report'), ('evidence', 'proposal'), ('replay', 'evidence'),
)
MAX_GRAPH = 4096


def _graph(nodes):
    return canonical(dict(schema='mc-census-dependency-graph-v1', nodes=nodes,
        dependencies=[list(edge) for edge in DEPENDENCIES],
        scope='FIXTURE_CONSISTENCY_ONLY', authority='advisory_only',
        execution_authorized=False, verdict_reuse_authorized=False,
        playback_authorized=False, publication='HOLD'))


def project_graph(artifact, result, observation, **scope):
    """Reconstruct evidence before projection; pin provenance remains external."""
    replay = replay_observation(artifact, result, observation, **scope)
    nodes = dict(zip(ROLES, map(digest, (artifact, result, observation.report,
        observation.proposal, observation.evidence, replay))))
    return _graph(nodes)


def _read(raw, pin):
    if (type(pin) is not str or not re.fullmatch('[0-9a-f]{64}', pin)
            or type(raw) is not bytes or not 1 <= len(raw) <= MAX_GRAPH
            or digest(raw) != pin):
        raise ValueError('graph bounds or pin mismatch')
    try:
        model = json.loads(raw.decode('ascii'), object_pairs_hook=_unique,
                           parse_constant=_constant)
    except (UnicodeError, RecursionError) as exc:
        raise ValueError('graph encoding or depth') from exc
    nodes = model.get('nodes') if type(model) is dict else None
    if (type(nodes) is not dict or set(nodes) != set(ROLES)
            or any(type(v) is not str or not re.fullmatch('[0-9a-f]{64}', v)
                   for v in nodes.values()) or _graph(nodes) != raw):
        raise ValueError('graph contract mismatch')
    return nodes


def compare_graphs(before, after, *, before_pin, after_pin):
    """Compare retained projections, not underlying evidence or authority.

    Edges mean dependent -> prerequisite. Raw reports are content leaves;
    their association with a particular artifact exists in the evidence node,
    not in a globally shared report identity. Identical bytes are not permission
    to skip a check. Pins must come from previously verified projections.
    """
    old, new = _read(before, before_pin), _read(after, after_pin)
    changed = {role for role in ROLES if old[role] != new[role]}
    affected = set(changed)
    # Fixed acyclic topology in prerequisite-first order.
    for dependent, prerequisite in DEPENDENCIES:
        if prerequisite in affected:
            affected.add(dependent)
    return canonical(dict(schema='mc-census-dependency-diff-v1',
        before_sha256=before_pin, after_sha256=after_pin,
        changed=[r for r in ROLES if r in changed],
        affected=[r for r in ROLES if r in affected],
        unaffected=[r for r in ROLES if r not in affected],
        scope='IDENTITY_COMPARISON_ONLY', authority='advisory_only',
        execution_authorized=False, verdict_reuse_authorized=False,
        playback_authorized=False, publication='HOLD'))
