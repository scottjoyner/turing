"""Replay a retained fixture observation without invoking a media observer."""
import re

from bloodshot_census import MAX_REPORT
from census_observation import Observation, canonical, digest, observe_fixture

MAX_PROPOSAL = 2048
MAX_EVIDENCE = 4096


def replay_observation(artifact, result, observation, *, artifact_pin, result_pin,
                       evidence_pin, expected_frames):
    """Reconstruct the observation from retained bytes and independent pins.

    This establishes consistency only, not historical decoder execution,
    independent pin provenance, or permission to reuse a verification verdict.
    No renderer, external callback, persistence, or live graph is involved.
    """
    if type(observation) is not Observation:
        raise ValueError('typed observation required')
    if type(evidence_pin) is not str or not re.fullmatch('[0-9a-f]{64}', evidence_pin):
        raise ValueError('invalid retained evidence pin')
    for raw, limit in ((observation.report, MAX_REPORT),
                       (observation.proposal, MAX_PROPOSAL),
                       (observation.evidence, MAX_EVIDENCE)):
        if type(raw) is not bytes or not 1 <= len(raw) <= limit:
            raise ValueError('retained observation bounds')
    if digest(observation.evidence) != evidence_pin:
        raise ValueError('retained evidence pin mismatch')
    # Only feed the previously retained bytes into the same pure fixture contract.
    reconstructed = observe_fixture(artifact, result, artifact_pin=artifact_pin,
        result_pin=result_pin, expected_frames=expected_frames,
        observer=lambda _: observation.report)
    if reconstructed != observation:
        raise ValueError('retained observation reconstruction mismatch')
    return canonical(dict(schema='mc-census-replay-v1', evidence_sha256=evidence_pin,
        artifact_sha256=artifact_pin, result_sha256=result_pin,
        report_sha256=digest(observation.report), proposal_sha256=digest(observation.proposal),
        frames=expected_frames, consistency='FIXTURE_RECONSTRUCTED',
        historical_decoder_execution='NOT_ESTABLISHED', worker_authentication='NOT_CHECKED',
        authority='advisory_only', execution_authorized=False,
        verdict_reuse_authorized=False, playback_authorized=False, publication='HOLD'))
