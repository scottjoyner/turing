#!/usr/bin/env python3
"""Loopback-only Firefox smoke of actual top-level HTML/DOM controls; no sandbox overrides."""
import base64, hashlib, http.server, io, json, pathlib, subprocess, sys, tempfile, threading, urllib.parse
from PIL import Image, ImageChops
root=pathlib.Path(__file__).resolve().parent.parent
fixture,baseline,out=map(pathlib.Path,sys.argv[1:4]);out.mkdir()
raw=(fixture/'world.bin').read_bytes();pin=json.loads((fixture/'pin.json').read_text())
assert hashlib.sha256(raw).hexdigest()==pin['digest']==sys.argv[4] and len(raw)<=1500000
page=(root/'web/spatial-world.html').read_text().replace('</body>','<script type="module" src="/smoke.mjs"></script></body>')
script=r"""
const status=document.querySelector('#spatial-status'),file=document.querySelector('#world-file'),pin=document.querySelector('#world-pin'),button=document.querySelector('#load-world'),canvas=document.querySelector('#spatial-view');
const wait=async pred=>{for(let i=0;i<250;i++){if(pred())return;await new Promise(r=>setTimeout(r,20));}throw Error('DOM state timeout');};
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const setFile=bytes=>{const dt=new DataTransfer();dt.items.add(new File([bytes],'world.bin'));file.files=dt.files;};
const snap=()=>canvas.toDataURL('image/png');
try{
 const bytes=new Uint8Array(await (await fetch('/world.bin')).arrayBuffer()),trusted=await (await fetch('/pin.json')).json();
 setFile(bytes);pin.value=JSON.stringify(trusted);button.click();
 await wait(()=>status.textContent.includes('"loaded": true')&&!button.disabled);
 const opened=JSON.parse(status.textContent),first=snap();check(opened.digest===trusted.digest&&opened.triangles===1356,'opened mesh');
 document.querySelector('[data-action="right"]').click();const right=JSON.parse(status.textContent),second=snap();check(right.camera.x===1,'button movement');
 const bad=bytes.slice();bad[bad.length-1]^=1;setFile(bad);button.click();await wait(()=>status.textContent.includes('artifact digest')&&!button.disabled);check(snap()===second,'rejected load changed pixels');
 document.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true,cancelable:true}));const reset=JSON.parse(status.textContent);check(reset.camera.x===0&&snap()===first,'keyboard reset');
 await fetch('/report',{method:'POST',body:JSON.stringify({status:'PASS',opened,right,reset,frames:[first,second],controls:4,userAgent:navigator.userAgent})});
}catch(e){await fetch('/report',{method:'POST',body:JSON.stringify({status:'FAIL',error:String(e)})});}
"""
if len(sys.argv)>5:
 partition_dir=pathlib.Path(sys.argv[5])
 compressed=(partition_dir/'east.bin.gz').exists()
 script=r"""
const status=document.querySelector('#spatial-status'),file=document.querySelector('#partition-files'),manifest=document.querySelector('#partition-manifest'),button=document.querySelector('#load-partitions'),canvas=document.querySelector('#spatial-view');
const wait=async pred=>{for(let i=0;i<250;i++){if(pred())return;await new Promise(r=>setTimeout(r,20));}throw Error('DOM state timeout');};
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const snap=()=>canvas.toDataURL('image/png');
const state=()=>JSON.parse(status.textContent);
const setFiles=entries=>{const dt=new DataTransfer();for(const [name,bytes] of entries)dt.items.add(new File([bytes],name+'.bin'+(COMPRESSED?'.gz':'')));file.files=dt.files;};
try{
 const m=await (await fetch('/manifest.json')).json(),east=new Uint8Array(await (await fetch('/east.bin')).arrayBuffer()),west=new Uint8Array(await (await fetch('/west.bin')).arrayBuffer());
 const mp=(await (await fetch('/manifest-pin.txt')).text()).trim();document.querySelector('#manifest-pin').value=mp;
 manifest.value=JSON.stringify(m);setFiles([['west',west],['east',east]]);button.click();await wait(()=>status.textContent.includes('"revision": 1')&&!button.disabled);
 const first=state(),full=snap();check(first.triangles===1356&&first.partitions.reads===2,'first residency');
 if(mp){check(first.digest===mp,'external manifest identity');const changed=structuredClone(m);changed.partitions.find(e=>e.id==='west').pin.digest='f'.repeat(64);manifest.value=JSON.stringify(changed);setFiles([['east',east]]);button.click();await wait(()=>status.textContent.includes('manifest digest mismatch')&&!button.disabled);check(snap()===full,'rejected catalog changed pixels');manifest.value=JSON.stringify(m);}if(COMPRESSED)check(first.partitions.expandedReads===2&&first.partitions.transportReadBytes<first.partitions.canonicalReadBytes,'compressed transport');
 setFiles([['east',east]]);button.click();await wait(()=>status.textContent.includes('"revision": 2')&&!button.disabled);
 const second=state(),partial=snap();check(second.partitions.reused===1&&second.partitions.evicted[0]==='west'&&partial!==full,'eviction');
 const bad=west.slice();bad[bad.length-1]^=1;setFiles([['east',east],['west',bad]]);button.click();await wait(()=>status.textContent.includes('Retained state:')&&!button.disabled);check(snap()===partial,'failed replacement changed pixels');
 setFiles([['east',east],['west',west]]);button.click();await wait(()=>status.textContent.includes('"revision": 3')&&!button.disabled);
 const third=state();check(third.partitions.reads===1&&third.partitions.reused===1&&snap()===full,'re-admit');
 document.querySelector('[data-action="right"]').click();check(state().camera.x===1,'move');
 const rightFrame=snap(),auto=document.querySelector('#open-stream'),cap=document.querySelector('#stream-cap');
 cap.value='1';auto.click();await wait(()=>status.textContent.includes('"revision": 4')&&!auto.disabled);
 const autoInitial=state();check(autoInitial.streaming&&autoInitial.partitions.resident.join()==='east','automatic initial');
 document.querySelector('[data-action="left"]').click();await wait(()=>status.textContent.includes('"revision": 5'));
 const crossed=state();check(crossed.camera.x===-1&&crossed.partitions.resident.join()==='west'&&crossed.partitions.reads===1,'camera crossing');
 document.querySelector('[data-action="left"]').click();await wait(()=>status.textContent.includes('"revision": 6'));
 const stay=state();check(stay.partitions.combinedReused&&stay.partitions.reads===0,'stationary resident set');
 document.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true,cancelable:true}));await wait(()=>status.textContent.includes('"revision": 7'));
 const reset=state();check(reset.camera.x===0&&reset.partitions.resident.join()==='east','camera reset');
 cap.value='2';auto.click();await wait(()=>status.textContent.includes('"revision": 8')&&!auto.disabled);
 const both=state();check(both.triangles===1356&&snap()===full,'stream full parity');
 const mixed=structuredClone(m);mixed.partitions.find(e=>e.id==='west').pin.receipt.stateHash='f'.repeat(64);manifest.value=JSON.stringify(mixed);cap.value='1';auto.click();await wait(()=>status.textContent.includes('incoherent partition receipts')&&!auto.disabled);check(snap()===full&&status.textContent.includes('Retained state:'),'mixed receipt preservation');
 await fetch('/report',{method:'POST',body:JSON.stringify({status:'PASS',first,second,third,autoInitial,crossed,stay,reset,both,frames:[full,rightFrame,snap()],controls:mp?13:11,userAgent:navigator.userAgent})});
}catch(e){await fetch('/report',{method:'POST',body:JSON.stringify({status:'FAIL',error:String(e)})});}
"""
if len(sys.argv)>5:script='const COMPRESSED='+str(compressed).lower()+';\n'+script
paths=['web/style.css','web/spatial-world.js','web/spatial-runtime.js','web/blood-residency-shadow.js','web/spatial-partitions.js','research/offline-r17/web/selected-browser/artifact.mjs','research/offline-r17/web/selected-navigation/perspective.mjs']
files={'/'+p:(root/p).read_bytes() for p in paths}
files.update({'/web/spatial-world.html':page.encode(),'/smoke.mjs':script.encode(),'/world.bin':raw,'/pin.json':json.dumps(pin).encode()})
if len(sys.argv)>5:
 for f in ['manifest.json','east.bin','west.bin']:files['/'+f]=(partition_dir/(f+'.gz' if compressed and f.endswith('.bin') else f)).read_bytes()
 files['/manifest-pin.txt']=(partition_dir/'manifest.sha256').read_bytes() if (partition_dir/'manifest.sha256').exists() else b''
done=threading.Event();result={}
class Handler(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  path=urllib.parse.urlsplit(self.path).path
  if path not in files:self.send_error(404);return
  b=files[path];self.send_response(200);self.send_header('Content-Length',str(len(b)));self.send_header('Content-Type','text/html' if path.endswith('.html') else 'text/css' if path.endswith('.css') else 'text/javascript' if path.endswith(('.js','.mjs')) else 'application/octet-stream')
  self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:");self.end_headers();self.wfile.write(b)
 def do_POST(self):
  n=int(self.headers.get('Content-Length','0'))
  if self.path!='/report' or done.is_set() or not 1<=n<=1000000:self.send_error(400);return
  result.update(json.loads(self.rfile.read(n)));self.send_response(204);self.end_headers();done.set()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with tempfile.TemporaryDirectory(prefix='turing-root-firefox-') as profile,(out/'firefox.log').open('wb') as log:
  proc=subprocess.Popen(['/usr/local/bin/firefox','--headless','--no-remote','--profile',profile,f'http://127.0.0.1:{server.server_port}/web/spatial-world.html'],stdout=log,stderr=subprocess.STDOUT)
  try:
   if not done.wait(35):raise RuntimeError('browser report timeout')
  finally:
   proc.terminate()
   try:proc.wait(timeout=10)
   except subprocess.TimeoutExpired:proc.kill();proc.wait()
finally:server.shutdown();server.server_close()
assert result['status']=='PASS',result
checks=0
for i,frame in enumerate(result.pop('frames')):
 b=base64.b64decode(frame.split(',',1)[1],validate=True);(out/f'frame-{i}.png').write_bytes(b)
 a=Image.open(io.BytesIO(b)).convert('RGBA');e=Image.open(baseline/f'frame-{0 if i==2 else i}.png').convert('RGBA')
 assert a.size==e.size==(128,128) and a.tobytes()==e.tobytes(),f'pixel parity {i}'
 checks+=128*128
result['pixelParity']=checks;result['artifactDigest']=pin['digest']
(out/'report.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
