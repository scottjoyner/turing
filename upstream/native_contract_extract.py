# Exact definitions transcribed from pinned media_native_profile.py (selected, not entire module).
from dataclasses import dataclass
import hashlib
import json
import re

FPS = 30
MAX_FRAMES = 30
MAX_OUTPUT = 16 * 1024 * 1024
MAX_WORK = 208 * 1024 * 1024


@dataclass(frozen=True)
class Plan:
    profile: str
    frames: int
    source_sha256: str

    def dimensions(self):
        if type(self.profile) is not str or self.profile not in ('portrait-1080p', 'landscape-1080p'):
            raise ValueError('unknown native profile')
        if type(self.frames) is not int or not 1 <= self.frames <= MAX_FRAMES:
            raise ValueError('frame budget refused')
        if type(self.source_sha256) is not str or not re.fullmatch('[0-9a-f]{64}', self.source_sha256):
            raise ValueError('source pin required')
        return (1080, 1920) if self.profile == 'portrait-1080p' else (1920, 1080)

    def raw_bytes(self):
        w, h = self.dimensions()
        return w*h*3//2*self.frames


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(body):
    return json.dumps(body, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('ascii')


def admit(plan, work_bytes):
    if type(plan) is not Plan:
        raise ValueError('typed render plan required')
    needed = 2*plan.raw_bytes()+plan.raw_bytes()//plan.frames+MAX_OUTPUT
    if type(work_bytes) is not int or not needed <= work_bytes <= MAX_WORK:
        raise ValueError('scratch byte budget refused')
    return needed
