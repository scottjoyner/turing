#!/usr/bin/env python3
"""Run exact canonical synthetic artifact in Firefox; no sandbox disabling options."""
import base64, hashlib, http.server, io, json, math, pathlib, struct, subprocess, sys, tempfile, threading, urllib.parse
from PIL import Image
root=pathlib.Path(__file__).resolve().parent
fixture=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir()
raw=(fixture/'world.bin').read_bytes();pin=json.loads((fixture/'pin.json').read_text())
assert hashlib.sha256(raw).hexdigest()==pin['digest']==sys.argv[3]
assert len(raw)<=1500000
header_size=struct.unpack_from('<I',raw,8)[0];h=json.loads(raw[12:12+header_size]);off=12+header_size+6*h['vertices']+4*h['indices']
faces=list(struct.iter_unpack('<hhhh',raw[off:]))
files={'/view.html':(root/'view.html').read_bytes(),'/navigation.mjs':(root/'navigation.mjs').read_bytes(),'/perspective.mjs':(root/'perspective.mjs').read_bytes(),'/oracle.mjs':(root/'oracle.mjs').read_bytes(),'/artifact.mjs':(root.parent/'selected-browser/artifact.mjs').read_bytes(),'/world.bin':raw}
done=threading.Event();result={}
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        path=urllib.parse.urlsplit(self.path).path
        if path not in files:self.send_error(404);return
        b=files[path];self.send_response(200);self.send_header('Content-Type','text/html' if path.endswith('.html') else 'text/javascript' if path.endswith('.mjs') else 'application/octet-stream')
        self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:");self.end_headers();self.wfile.write(b)
    def do_POST(self):
        if self.path!='/report' or done.is_set():self.send_error(400);return
        n=int(self.headers.get('Content-Length','0'))
        if not 1<=n<=1000000:self.send_error(413);return
        try:result.update(json.loads(self.rfile.read(n)))
        except Exception:self.send_error(400);return
        self.send_response(204);self.end_headers();done.set()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/view.html?'+urllib.parse.urlencode({'pin':json.dumps(pin,separators=(',',':'))})
try:
    with tempfile.TemporaryDirectory(prefix='turing-nav-firefox-') as profile,(out/'firefox.log').open('wb') as log:
        p=subprocess.Popen(['/usr/local/bin/firefox','--headless','--no-remote','--profile',profile,url],stdout=log,stderr=subprocess.STDOUT)
        try:
            if not done.wait(35):raise RuntimeError('browser report timeout')
        finally:
            p.terminate()
            try:p.wait(timeout=10)
            except subprocess.TimeoutExpired:p.kill();p.wait()
finally:server.shutdown();server.server_close()
assert result['status']=='PASS',result
assert result['events']==7 and len(result['frames'])==7 and len(result['intervals'])==6
expected_cameras=[(0,0,0),(1,0,0),(1,1,0),(1,1,1),(0,1,1),(0,0,1),(0,0,0)]
total=0
for i,frame in enumerate(result['frames']):
    c=frame['camera'];assert (c['x'],c['z'],c['yaw'])==expected_cameras[i] and c['y']==0
    data=base64.b64decode(frame.pop('png').split(',',1)[1],validate=True);(out/f'frame-{i}.png').write_bytes(data)
    im=Image.open(io.BytesIO(data)).convert('RGB');assert im.size==(128,128)
    # Independent Python ray intersection against canonical axis-aligned face rows.
    angle=c['yaw']*math.pi/24;co,si=math.cos(angle),math.sin(angle);o=[c['x'],0,c['z']]
    count=0
    for y in range(2,128,4):
        for x in range(2,128,4):
            u=(x+.5-64)/96;v=(64-y-.5)/96;ray=[co*u+si,v,-si*u+co]
            best=float('inf');idx=-1
            for j,f in enumerate(faces):
                axis=f[3]//2
                if abs(ray[axis])<1e-12:continue
                t=(f[axis]+f[3]%2-o[axis])/ray[axis]
                if t<.25 or t>best+1e-9:continue
                if any(not f[k]-1e-9<=o[k]+t*ray[k]<=f[k]+1+1e-9 for k in range(3) if k!=axis):continue
                if t<best-1e-9 or (abs(t-best)<=1e-9 and (idx<0 or j<idx)):best=t;idx=j
            d=faces[idx][3] if idx>=0 else -1
            expected=(18,24,34) if d<0 else (55+25*d,180-15*d,230-20*d)
            assert im.getpixel((x,y))==expected,(i,x,y,im.getpixel((x,y)),expected)
            count+=1
    frame['independentPngChecks']=count;frame['pngSha256']=hashlib.sha256(data).hexdigest();total+=count
result['independentPngChecks']=total;result['artifactDigest']=pin['digest']
(out/'browser-report.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
