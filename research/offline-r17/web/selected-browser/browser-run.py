#!/usr/bin/env python3
"""Local bounded headless Firefox test; normal browser sandbox configuration."""
import base64, hashlib, http.server, json, pathlib, subprocess, sys, tempfile, threading, time, urllib.parse
from PIL import Image
root=pathlib.Path(__file__).resolve().parent
out=pathlib.Path(sys.argv[1]).resolve()
pin=json.loads((out/'pin.json').read_text())
oracle=(out/'oracle.json').read_bytes()
oracle_hash=hashlib.sha256(oracle).hexdigest()
# Independent expected values are supplied by the fixture harness, not selected from the artifact.
assert hashlib.sha256((out/'world.bin').read_bytes()).hexdigest()==pin['digest']
done=threading.Event()
result={}
paths={'/view.html':root/'view.html','/viewer.mjs':root/'viewer.mjs','/artifact.mjs':root/'artifact.mjs','/world.bin':out/'world.bin','/oracle.json':out/'oracle.json'}
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        p=paths.get(urllib.parse.urlsplit(self.path).path)
        if not p: self.send_error(404);return
        data=p.read_bytes()
        mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.bin':'application/octet-stream'}[p.suffix]
        self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:");self.end_headers();self.wfile.write(data)
    def do_POST(self):
        if self.path!='/report' or done.is_set():self.send_error(400);return
        n=int(self.headers.get('Content-Length','0'))
        if n<1 or n>1000000:self.send_error(413);return
        try:result.update(json.loads(self.rfile.read(n)))
        except Exception:self.send_error(400);return
        self.send_response(204);self.end_headers();done.set()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)+'/view.html?'+urllib.parse.urlencode({'pin':json.dumps(pin,separators=(',',':')),'oracle':oracle_hash})
try:
    with tempfile.TemporaryDirectory(prefix='turing-firefox-') as profile, (out/'firefox.log').open('wb') as log:
        p=subprocess.Popen(['/usr/local/bin/firefox','--headless','--no-remote','--profile',profile,url],stdout=log,stderr=subprocess.STDOUT)
        try:
            if not done.wait(30):raise RuntimeError('browser report timeout; see firefox.log')
        finally:
            p.terminate()
            try:p.wait(timeout=10)
            except subprocess.TimeoutExpired:p.kill();p.wait()
finally:server.shutdown();server.server_close()
assert result['status']=='PASS',result
png=result.pop('png')
assert png.startswith('data:image/png;base64,')
data=base64.b64decode(png.split(',',1)[1],validate=True)
(out/'render.png').write_bytes(data)
im=Image.open(out/'render.png').convert('RGB')
assert im.size==(800,320)
checks=0
for i,m in enumerate(json.loads(oracle)['masks']):
    for y in range(m['height']):
        for x in range(m['width']):
            r,g,b=im.getpixel(([8,280,552][i]+7*x+4,24+7*y+2))
            assert int(r<120 and b>100)==m['mask'][y*m['width']+x],(i,x,y)
            checks+=1
assert checks==result['checks']
result['independentPngChecks']=checks
result['pngSha256']=hashlib.sha256(data).hexdigest()
(out/'browser-report.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))
