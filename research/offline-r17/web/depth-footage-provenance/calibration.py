"""R54B: exact provenance verification and explicitly supplied raster calibration.
No depth/pose inference or physical calibration claim. Private media remains local.
"""
import hashlib, json, math, os, stat, re
from pathlib import Path
from ingest import MAX_BYTES, INDICES, FRAME_BYTES, source_guard, nas_guard
SHA=re.compile(r'[0-9a-f]{64}\Z')
MAX_JSON=65536
def sha(b): return hashlib.sha256(b).hexdigest()
def pin(v):
    if not isinstance(v,str) or not SHA.fullmatch(v): raise ValueError('expected SHA-256')
    return v
def integer(v,lo,hi):
    if type(v) is not int or not lo<=v<=hi: raise ValueError('integer bounds')
    return v
def strict_json(b):
    def pairs(p):
        out={}
        for k,v in p:
            if k in out: raise ValueError('duplicate JSON key')
            out[k]=v
        return out
    def invalid(_): raise ValueError('nonfinite JSON')
    try: return json.loads(b,object_pairs_hook=pairs,parse_constant=invalid)
    except (UnicodeError,RecursionError,TypeError) as e: raise ValueError('JSON format') from e
def exact(obj,keys):
    if type(obj) is not dict or set(obj)!=set(keys): raise ValueError('receipt schema')
    return obj
def read_at(dfd,name,limit,guard,retain=True):
    if guard: guard()
    fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=dfd)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or not 1<=s.st_size<=limit: raise ValueError('artifact size or type')
        h=hashlib.sha256(); parts=[]; n=0
        while True:
            if guard: guard()
            b=os.read(fd,min(1024*1024,limit+1-n))
            if not b: break
            n+=len(b)
            if n>s.st_size or n>limit: raise ValueError('artifact grew')
            h.update(b)
            if retain: parts.append(b)
        t=os.fstat(fd)
        if n!=s.st_size or (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)!=(t.st_dev,t.st_ino,t.st_size,t.st_mtime_ns,t.st_ctime_ns): raise ValueError('artifact changed')
        if guard: guard()
        return n,h.hexdigest(),b''.join(parts) if retain else None
    finally: os.close(fd)
def verify_bundle(directory,expected_receipt_sha256,real=False):
    """Read-only; independently retained receipt digest is required, not auto-discovered."""
    expected=pin(expected_receipt_sha256)
    p=Path(directory)
    if not real and p.resolve().is_relative_to(Path('/nas')): raise ValueError('NAS mode required')
    guard=source_guard if real else None
    if real: guard(); nas_guard(p); guard()
    dfd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        _,digest,raw=read_at(dfd,'receipt.json',MAX_JSON,guard)
        if digest!=expected: raise ValueError('receipt digest mismatch')
        r=exact(strict_json(raw),('version','source_class','source','extraction','repeat_exact','calibration','depth','pose','tool'))
        if (r['version'],r['source_class'],r['repeat_exact'],r['calibration'],r['depth'],r['pose'])!=('turing/video-provenance/v1','nas-media' if real else 'synthetic',True,'UNAVAILABLE','NOT_ESTIMATED','NOT_ESTIMATED') or r['repeat_exact'] is not True: raise ValueError('receipt status')
        s=exact(r['source'],('bytes','sha256'));integer(s['bytes'],1,MAX_BYTES);pin(s['sha256'])
        e=exact(r['extraction'],('stream','format','rgb_width','rgb_height','pixel_format','frames','rgb_sha256','rgb_bytes'))
        if (e['rgb_width'],e['rgb_height'],e['pixel_format'],e['rgb_bytes'])!=(64,64,'rgb24',4*FRAME_BYTES): raise ValueError('RGB contract')
        if not isinstance(e['stream'],dict): raise ValueError('stream contract')
        width=integer(e['stream'].get('width'),1,3840);height=integer(e['stream'].get('height'),1,2160)
        if not isinstance(r['tool'],str) or not r['tool'] or len(r['tool'])>512: raise ValueError('decoder tool')
        if type(e['frames']) is not list or len(e['frames'])!=4: raise ValueError('frame coverage')
        pts=[]
        for i,f in enumerate(e['frames']):
            exact(f,('decode_index','pts','sha256'))
            if integer(f['decode_index'],0,24)!=INDICES[i]: raise ValueError('frame ordinal')
            pts.append(integer(f['pts'],-(1<<63),(1<<63)-1));pin(f['sha256'])
        if any(a>=b for a,b in zip(pts,pts[1:])): raise ValueError('frame PTS')
        pin(e['rgb_sha256'])
        n,h,_=read_at(dfd,'source.snapshot',MAX_BYTES,guard,False)
        if (n,h)!=(s['bytes'],s['sha256']): raise ValueError('source digest mismatch')
        n,h,rgb=read_at(dfd,'frames.rgb',4*FRAME_BYTES,guard)
        if (n,h)!=(e['rgb_bytes'],e['rgb_sha256']): raise ValueError('RGB digest mismatch')
        for i,f in enumerate(e['frames']):
            if sha(rgb[i*FRAME_BYTES:(i+1)*FRAME_BYTES])!=f['sha256']: raise ValueError('individual frame digest mismatch')
        # Recheck the receipt and directory identity after all reads. Protected,
        # quiescent directories remain a caller precondition.
        _,after,_=read_at(dfd,'receipt.json',MAX_JSON,guard,False)
        st=os.fstat(dfd);now=os.stat(p,follow_symlinks=False)
        if after!=expected or (st.st_dev,st.st_ino)!=(now.st_dev,now.st_ino): raise ValueError('bundle identity changed')
        return {'receipt_sha256':expected,'source_sha256':s['sha256'],'source_bytes':s['bytes'],'native_width':width,'native_height':height,'source_class':r['source_class'],'frames':[dict(f) for f in e['frames']],'rgb_sha256':e['rgb_sha256'],'decoder':r['tool']}
    finally: os.close(dfd)
def calibrated_envelope(directory,expected_receipt_sha256,calibration_bytes,expected_calibration_sha256,real=False):
    """Calibration bytes supplied and pinned by caller; this verifies binding, not metrology."""
    expected=pin(expected_calibration_sha256)
    if type(calibration_bytes) is not bytes or not 1<=len(calibration_bytes)<=MAX_JSON or sha(calibration_bytes)!=expected: raise ValueError('calibration digest mismatch')
    c=exact(strict_json(calibration_bytes),('version','source_sha256','width','height','model','pixel_centers','fx','fy','cx','cy'))
    if c['version']!='turing/raster-calibration/v1' or c['model']!='rectified-pinhole' or c['pixel_centers']!='integer': raise ValueError('unsupported calibration model')
    pin(c['source_sha256']);w=integer(c['width'],1,3840);h=integer(c['height'],1,2160)
    for k in ('fx','fy','cx','cy'):
        v=c[k]
        if type(v) not in (int,float) or not -1000000<=v<=1000000 or not math.isfinite(v): raise ValueError('intrinsic bounds')
    if c['fx']<=0 or c['fy']<=0: raise ValueError('focal length')
    b=verify_bundle(directory,expected_receipt_sha256,real)
    if (c['source_sha256'],w,h)!=(b['source_sha256'],b['native_width'],b['native_height']): raise ValueError('calibration source binding')
    sx,sy=64/w,64/h
    # Integer pixel-center coordinates: x'=sx*(x+0.5)-0.5.
    # Independent scaling is intentional; no crop or aspect-preservation claim.
    intrinsic={'fx':c['fx']*sx,'fy':c['fy']*sy,'cx':(c['cx']+0.5)*sx-0.5,'cy':(c['cy']+0.5)*sy-0.5}
    return {'version':'turing/calibrated-rgb-envelope/v1','provenance':b,'calibration_sha256':expected,'calibration_status':'SUPPLIED_PINNED_NOT_METROLOGY_VERIFIED','native_intrinsics':{k:c[k] for k in ('fx','fy','cx','cy')},'rgb_intrinsics':intrinsic,'transform':{'width':64,'height':64,'scale_x':sx,'scale_y':sy,'pixel_centers':'integer','resize':'area','rotation':'none'},'depth':'NOT_ESTIMATED','pose':'NOT_ESTIMATED'}
