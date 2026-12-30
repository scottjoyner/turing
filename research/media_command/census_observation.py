"""Local fixture observation binding; not proof of decoder execution."""
import hashlib
import json
import re
from dataclasses import dataclass

from bloodshot_census import MAX_FRAMES, normalize_frames_report, _unique, _constant

MAX_ARTIFACT = 16 * 1024 * 1024
MAX_RESULT = 4096
RESULT_PINS = ('intent_sha256', 'job', 'source_sha256', 'artifact_sha256',
               'manifest_sha256', 'candidate_id')


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(body):
    return json.dumps(body, sort_keys=True, separators=(',', ':')).encode('ascii')


@dataclass(frozen=True)
class Observation:
    report: bytes
    proposal: bytes
    evidence: bytes


def observe_fixture(artifact, result, *, artifact_pin, result_pin, expected_frames, observer):
    """Pass exact immutable bytes to a trusted local fixture callback.

    Both pins and frame count must come from independently retained native
    verification. This checks the result-to-artifact join, not the full
    native intent or manifest contract.
    The callback is trusted to observe those bytes, not an authentication or
    decoder proof. No external tool is invoked by this module.
    """
    if any(type(p) is not str or not re.fullmatch('[0-9a-f]{64}', p)
           for p in (artifact_pin, result_pin)):
        raise ValueError('invalid retained pins')
    if type(expected_frames) is not int or not 1 <= expected_frames <= MAX_FRAMES:
        raise ValueError('invalid frame census')
    if type(artifact) is not bytes or not 1 <= len(artifact) <= MAX_ARTIFACT:
        raise ValueError('artifact bounds')
    if digest(artifact) != artifact_pin:
        raise ValueError('artifact pin mismatch')
    if type(result) is not bytes or not 1 <= len(result) <= MAX_RESULT or digest(result) != result_pin:
        raise ValueError('result bounds or pin mismatch')
    try:
        row = json.loads(result.decode('ascii'), object_pairs_hook=_unique, parse_constant=_constant)
        if (type(row) is not dict or set(row) != set(RESULT_PINS) | {'schema', 'artifact_bytes', 'publication'}
                or any(type(row[k]) is not str or not re.fullmatch('[0-9a-f]{64}', row[k]) for k in RESULT_PINS)
                or row['schema'] != 'mc-native-prerender-result-v1' or row['publication'] != 'HOLD'
                or row['artifact_sha256'] != artifact_pin or type(row['artifact_bytes']) is not int
                or row['artifact_bytes'] != len(artifact) or canonical(row) != result):
            raise ValueError('result artifact binding mismatch')
    except (UnicodeError, RecursionError) as exc:
        raise ValueError('invalid result encoding or depth') from exc
    report = observer(artifact)
    proposal = normalize_frames_report(report, result_pin=result_pin,
                                       expected_frames=expected_frames)
    evidence = canonical(dict(schema='mc-census-observation-v1',
        artifact_sha256=artifact_pin, artifact_bytes=len(artifact),
        result_sha256=result_pin, report_sha256=digest(report),
        proposal_sha256=digest(proposal), frames=expected_frames,
        observer_scope='TRUSTED_LOCAL_FIXTURE', decoder_execution='NOT_ESTABLISHED',
        worker_authentication='NOT_CHECKED', authority='advisory_only',
        execution_authorized=False, verdict_reuse_authorized=False,
        playback_authorized=False, publication='HOLD'))
    return Observation(report, proposal, evidence)
