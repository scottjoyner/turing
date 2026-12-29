"""Package explicitly supplied axial depth and rigid pose into TURDEP01.
No depth/pose estimator. Real-media packaging is not admitted by this pilot.
"""
import math,struct
from calibration import calibrated_envelope,exact,integer,pin,sha,strict_json
MAX_JSON=131072
def f32(x,lo,hi):
    if type(x) not in (int,float) or not lo<=x<=hi or not math.isfinite(x): raise ValueError('FP32 value bounds')
    y=struct.unpack('<f',struct.pack('<f',x))[0]
    if not lo<=y<=hi or (x!=0 and y==0): raise ValueError('FP32 representation bounds')
    return y
def rigid(p):
    r=[p[0:3],p[4:7],p[8:11]]
    for i in range(3):
        for j in range(3):
            if abs(sum(a*b for a,b in zip(r[i],r[j]))-(1 if i==j else 0))>1e-5: raise ValueError('nonrigid pose')
    a,b,c=r
    det=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0])
    if abs(det-1)>1e-5: raise ValueError('improper pose')
def package_frame(directory,receipt_pin,calibration_bytes,calibration_pin,samples_bytes,samples_pin,*,real=False):
    if real: raise ValueError('real depth packaging HOLD')
    expected=pin(samples_pin)
    if type(samples_bytes) is not bytes or not 1<=len(samples_bytes)<=MAX_JSON or sha(samples_bytes)!=expected: raise ValueError('samples digest mismatch')
    s=exact(strict_json(samples_bytes),('version','receipt_sha256','calibration_sha256','frame_sha256','decode_index','width','height','depth_model','unit','pose_model','cell','depth','pose'))
    if (s['version'],s['depth_model'],s['unit'],s['pose_model'])!=('turing/supplied-depth-pose/v1','axial-camera-z','meter','camera-to-world-row-major-3x4'): raise ValueError('depth or pose convention')
    if (pin(s['receipt_sha256']),pin(s['calibration_sha256']))!=(pin(receipt_pin),pin(calibration_pin)): raise ValueError('provenance pin binding')
    frame_pin=pin(s['frame_sha256']);ordinal=integer(s['decode_index'],0,24)
    if integer(s['width'],1,64)!=64 or integer(s['height'],1,64)!=64: raise ValueError('depth raster shape')
    if type(s['depth']) is not list or len(s['depth'])!=4096 or type(s['pose']) is not list or len(s['pose'])!=12: raise ValueError('sample shape')
    depth=[f32(x,0,128) for x in s['depth']];pose=[f32(x,-128,128) for x in s['pose']]
    rigid(s['pose']);rigid(pose);cell=f32(s['cell'],.125,4)
    e=calibrated_envelope(directory,receipt_pin,calibration_bytes,calibration_pin)
    frames=e['provenance']['frames']
    matches=[(i,f) for i,f in enumerate(frames) if f['decode_index']==ordinal and f['sha256']==frame_pin]
    if len(matches)!=1: raise ValueError('RGB frame binding')
    seq=matches[0][0]+1
    k=e['rgb_intrinsics'];fx,fy=[f32(k[v],1,4096) for v in ('fx','fy')];cx,cy=[f32(k[v],-64,128) for v in ('cx','cy')]
    b=struct.pack('<8s4HI17f8x4096f',b'TURDEP01',1,64,64,0,seq,fx,fy,cx,cy,cell,*pose,*depth)
    if len(b)!=16480: raise ValueError('frame encoding invariant')
    report={'version':'turing/depth-package/v1','receipt_sha256':receipt_pin,'calibration_sha256':calibration_pin,'supplied_samples_sha256':expected,'frame_sha256':frame_pin,'decode_index':ordinal,'sequence':seq,'depth_frame_sha256':sha(b),'depth_frame_bytes':len(b),'depth_pose_status':'SUPPLIED_PINNED_NOT_ESTIMATOR_VERIFIED','calibration_status':e['calibration_status'],'depth_model':'axial-camera-z','unit':'meter','nonzero_samples':sum(x>0 for x in depth)}
    return b,report
