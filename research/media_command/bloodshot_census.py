"""Normalize Bloodshot's pinned `frames --at ... --no-audio --json` report.

Advisory only. The report contains no input artifact hash; the caller must
retain the result pin and separately establish which artifact was inspected.
Never open the report's output path or treat its data as a media audit.
"""
import json
import math
import re

MAX_REPORT = 16384
MAX_FRAMES = 30
FPS = 30
TIME_TOLERANCE_S = 1e-6


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def _constant(value):
    raise ValueError('nonfinite JSON constant')


def _time(value, expected):
    return (type(value) in (int, float) and 0 <= value <= 1.000001
            and math.isfinite(value) and abs(value - expected) <= TIME_TOLERANCE_S)


def normalize_frames_report(raw, *, result_pin, expected_frames):
    """Return a canonical mc-frame-census-v1 proposal, not a trusted receipt."""
    if (type(result_pin) is not str or not re.fullmatch('[0-9a-f]{64}', result_pin)
            or type(expected_frames) is not int or not 1 <= expected_frames <= MAX_FRAMES):
        raise ValueError('invalid retained scope')
    if type(raw) is not bytes or not 1 <= len(raw) <= MAX_REPORT:
        raise ValueError('report bounds')
    try:
        report = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique,
                            parse_constant=_constant)
    except (UnicodeError, RecursionError) as exc:
        raise ValueError('invalid report encoding or depth') from exc
    if (type(report) is not dict or set(report) != {'out', 'frames'}
            or type(report['out']) is not str or not 1 <= len(report['out']) <= 4096
            or type(report['frames']) is not list or len(report['frames']) != expected_frames):
        raise ValueError('expected complete explicit no-audio frame report')
    for i, row in enumerate(report['frames']):
        if (type(row) is not dict or set(row) != {'index', 'time_s', 'end_s', 'tile'}
                or type(row['index']) is not int or row['index'] != i
                or not _time(row['time_s'], i/FPS) or not _time(row['end_s'], (i+1)/FPS)):
            raise ValueError('frame order or CFR interval mismatch')
        tile = row['tile']
        if (type(tile) is not list or len(tile) != 4
                or any(type(v) is not int or not 0 <= v <= 2**31-1 for v in tile)
                or tile[2] == 0 or tile[3] == 0):
            raise ValueError('invalid reported tile shape')
    return json.dumps({'schema': 'mc-frame-census-v1', 'result_sha256': result_pin,
                       'fps': FPS, 'indices': list(range(expected_frames))},
                      sort_keys=True, separators=(',', ':')).encode('ascii')
