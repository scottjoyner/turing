"""Bounded local video provenance pilot. RGB is not depth or camera calibration."""
import hashlib, json, os, re, stat, subprocess
from pathlib import Path
MAX_BYTES=32*1024*1024
INDICES=(0,8,16,24)
WIDTH=HEIGHT=64
FRAME_BYTES=WIDTH*HEIGHT*3
def sha(b): return hashlib.sha256(b).hexdigest()
def run(args,timeout=20):
    r=subprocess.run(args,stdin=subprocess.DEVNULL,capture_output=True,timeout=timeout,check=False)
    if r.returncode: raise ValueError("media tool failed")
    return r
def source_guard():
    with open('/proc/meminfo') as f:
        m={k:int(v.split()[0]) for k,v in (line.split(':',1) for line in f) if k in ('MemAvailable','SwapFree')}
    if m['MemAvailable']<1048576 and m['SwapFree']==0: raise ValueError("memory admission HOLD")
    with open('/proc/pressure/io') as f:
        p=[float(x.split('=')[1]) for line in f for x in line.split() if x.startswith(('avg10=','avg60=','avg300='))]
    if len(p)!=6 or max(p)>=5: raise ValueError("I/O admission HOLD")
    return p
def nas_guard(path):
    # Check the actual resolved NAS mount and distinct root filesystem.
    p=Path(path).resolve(strict=True)
    if not p.is_relative_to(Path('/nas')): raise ValueError("outside NAS")
    r=run(['findmnt','-T',str(p),'-n','-o','FSTYPE,SOURCE'],5).stdout.decode().splitlines()
    expected=os.environ.get('TURING_NAS_SOURCE')
    if not expected or not any(x.split()==['cifs',expected] for x in r) or p.stat().st_dev!=Path('/nas').stat().st_dev or p.stat().st_dev==Path('/').stat().st_dev: raise ValueError("NAS admission HOLD")
    return p
def stage_source(source,dest,guard=None):
    source=Path(source)
    if guard: guard()
    fd=os.open(source,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or not 1<=s.st_size<=MAX_BYTES: raise ValueError("source size or type")
        h=hashlib.sha256(); n=0
        with open(dest,'xb') as out:
            while True:
                if guard: guard()
                b=os.read(fd,1024*1024)
                if not b: break
                n+=len(b)
                if n>MAX_BYTES or n>s.st_size: raise ValueError("source grew")
                h.update(b);out.write(b)
            out.flush();os.fsync(out.fileno())
        t=os.fstat(fd)
        if n!=s.st_size or (s.st_size,s.st_mtime_ns,s.st_ctime_ns,s.st_ino,s.st_dev)!=(t.st_size,t.st_mtime_ns,t.st_ctime_ns,t.st_ino,t.st_dev): raise ValueError("source changed")
        return {"bytes":n,"sha256":h.hexdigest()}
    finally: os.close(fd)
def extract(snapshot,guard=None):
    if guard: guard()
    snapshot=str(Path(snapshot).resolve(strict=True))
    p=run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,time_base:format=format_name,duration','-of','json',snapshot],10)
    m=json.loads(p.stdout)
    streams=m.get('streams',[])
    if len(streams)!=1 or not 1<=streams[0]['width']<=3840 or not 1<=streams[0]['height']<=2160: raise ValueError("video dimensions or stream")
    if guard: guard()
    filt="select="+"+".join(f"eq(n\\,{i})" for i in INDICES)+",showinfo,scale=64:64:flags=area,format=rgb24"
    r=run(['ffmpeg','-nostdin','-hide_banner','-loglevel','info','-threads','1','-filter_threads','1','-max_pixels','8294400','-noautorotate','-i',snapshot,'-map','0:v:0','-an','-sn','-dn','-vf',filt,'-fps_mode','passthrough','-frames:v',str(len(INDICES)),'-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
    if len(r.stdout)!=len(INDICES)*FRAME_BYTES: raise ValueError("incomplete selected frame set")
    lines=re.findall(r'Parsed_showinfo_\d+.*?\bn:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:',r.stderr.decode(errors='replace'))
    if len(lines)!=len(INDICES) or [int(x[0]) for x in lines]!=list(range(len(INDICES))): raise ValueError("frame timestamp coverage")
    pts=[int(x[1]) for x in lines]
    if any(b<=a for a,b in zip(pts,pts[1:])): raise ValueError("nonmonotonic PTS")
    frames=[{"decode_index":i,"pts":pts[k],"sha256":sha(r.stdout[k*FRAME_BYTES:(k+1)*FRAME_BYTES])} for k,i in enumerate(INDICES)]
    if guard: guard()
    return {"stream":streams[0],"format":m.get('format',{}),"rgb_width":WIDTH,"rgb_height":HEIGHT,"pixel_format":"rgb24","frames":frames,"rgb_sha256":sha(r.stdout),"rgb_bytes":len(r.stdout)},r.stdout
def qualify(source,out,real=False):
    source=Path(source);out=Path(out)
    if not real and any(p.resolve().is_relative_to(Path('/nas')) for p in (source,out)): raise ValueError("NAS mode required")
    guard=source_guard if real else None
    if real:
        nas_guard(source);nas_guard(out.parent);guard()
    out.mkdir(mode=0o700,exist_ok=False)
    snap=out/'source.snapshot'
    pin=stage_source(source,snap,guard)
    a,raw=extract(snap,guard);b,raw2=extract(snap,guard)
    if a!=b or raw!=raw2: raise ValueError("nondeterministic extraction")
    if guard: guard()
    if sha(snap.read_bytes())!=pin['sha256']: raise ValueError("snapshot changed")
    # No private pixels or file paths in a public receipt. Keep all artifacts local.
    report={"version":"turing/video-provenance/v1","source_class":"nas-media" if real else "synthetic","source":pin,"extraction":a,"repeat_exact":True,"calibration":"UNAVAILABLE","depth":"NOT_ESTIMATED","pose":"NOT_ESTIMATED","tool":run(['ffmpeg','-version'],5).stdout.decode().splitlines()[0]}
    if real: guard()
    for name,data in [('frames.rgb',raw),('receipt.json',(json.dumps(report,sort_keys=True,indent=2)+'\n').encode())]:
        with open(out/name,'xb') as f: f.write(data);f.flush();os.fsync(f.fileno())
    return report
if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('source');p.add_argument('out');p.add_argument('--nas-real',action='store_true')
    a=p.parse_args();r=qualify(a.source,a.out,a.nas_real)
    print(json.dumps(r,sort_keys=True))
