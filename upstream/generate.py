from pathlib import Path
import hashlib
import json
from native_contract_extract import Plan, admit, MAX_WORK
from intent_extract import intent, job

def generate():
    out = []
    for profile, frames, y in [('portrait-1080p', 1, 96), ('landscape-1080p', 15, 160)]:
        # Hash actual deterministic synthetic planar YUV bytes without saving source files.
        plane = 1080*1920
        frame = bytes([y])*plane + bytes([128])*(plane//2)
        h = hashlib.sha256()
        for _ in range(frames): h.update(frame)
        plan = Plan(profile, frames, h.hexdigest())
        work = 2*plan.raw_bytes()+len(frame)+16*1048576
        assert admit(plan, work) == work <= MAX_WORK
        raw = intent(plan, work_bytes=work)
        out.append(dict(label=profile, wire=raw.decode('ascii'), pin=hashlib.sha256(raw).hexdigest(), job=job(raw)))
    return '// Generated from pinned native contract extracts; synthetic YUV source hashes.\nexport const fixtures = Object.freeze('+json.dumps(out,separators=(',',':'))+'.map(Object.freeze));\n'

if __name__ == '__main__':
    Path(__file__).resolve().parents[1].joinpath('web/media-intent-fixtures.mjs').write_text(generate(),encoding='utf-8')
