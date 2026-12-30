# Exact definitions transcribed from pinned prerender_handoff.py (selected, not entire module).
import hashlib
import native_contract_extract as native

RECIPE='mc-native-lossless-h264-crf0-cpu1-v1'
RENDERER_BLOB='715af42926ba966bcf6dc0b559fbf2f579efb89c'
MAX_SPEC=4096

def intent(plan,*,work_bytes):
    needed=native.admit(plan,work_bytes)
    w,h=plan.dimensions()
    return native.canonical(dict(schema='mc-native-prerender-intent-v1',
        scope='SYNTHETIC_FIXTURE_ONLY',recipe=RECIPE,renderer_git_blob=RENDERER_BLOB,
        source_sha256=plan.source_sha256,source_bytes=plan.raw_bytes(),profile=plan.profile,
        width=w,height=h,frames=plan.frames,fps=native.FPS,pixel_format='yuv420p',
        output_codec='h264',audio='NONE',threads=1,work_bytes=work_bytes,
        planned_scratch=needed,max_output_bytes=native.MAX_OUTPUT,
        publication='HOLD',privacy='PENDING',rights='UNVERIFIED',human_approved=False))

def job(spec):
    return hashlib.sha256(b'MC-NATIVE-PRERENDER-INTENT-V1\0'+spec).hexdigest()
