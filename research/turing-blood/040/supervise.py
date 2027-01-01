"""Private local browser experiment; sampled RSS guard, not a kernel memory limit."""
import argparse,hashlib,http.server,json,mimetypes,os,pathlib,secrets,signal,subprocess,tempfile,threading,time,urllib.parse
P=pathlib.Path.cwd()
a=argparse.ArgumentParser()
a.add_argument('label');a.add_argument('layout',choices=['xy','xz']);a.add_argument('mode',choices=['baseline','decoded']);a.add_argument('pressure',type=int,choices=[0,32]);a.add_argument('rss_mib',type=int,choices=[64,1792]);a.add_argument('deadline_ms',type=int,choices=[150,20000])
v=a.parse_args();assert v.label.isalnum()
out=P/'runs'/v.label;out.mkdir(parents=True,exist_ok=False)
sha=lambda b:hashlib.sha256(b).hexdigest()
enc=lambda x:json.dumps(x,separators=(',',':'),sort_keys=True).encode()
nonce=secrets.token_hex(16)
files={}
root=P/'turing'
for f in (root/'web').glob('*'):
 if f.is_file() and f.suffix in ('.js','.css','.html'):files['/web/'+f.name]=f.read_bytes()
for f in (root/'research').rglob('*.mjs'):files['/'+str(f.relative_to(root))]=f.read_bytes()
files['/web/spatial-world.html']=files['/web/spatial-world.html'].replace(b'</body>',b'<script type="module" src="/arm.mjs"></script></body>')
s=(P/'arm.mjs').read_text()
for k,x in {'__LAYOUT__':json.dumps(v.layout),'__PI__':'3','__MODE__':json.dumps(v.mode),'__PRESSURE_MIB__':str(v.pressure),'__NONCE__':nonce}.items():s=s.replace(k,x)
files['/arm.mjs']=s.encode();files['/bitmask.wasm']=(P/'bitmask.wasm').read_bytes()
d=P/'layouts'/v.layout
for f in d.iterdir():
 if f.name in ('manifest.json','fixture-config.json','oracle.json') or (f.name.startswith('r') and f.suffix=='.bin'):files['/layouts/'+v.layout+'/'+f.name]=f.read_bytes()
cfg=json.loads((d/'fixture-config.json').read_bytes())
inventory=enc({k:sha(b) for k,b in files.items()});(out/'served-inventory.json').write_bytes(inventory);(out/'served-arm.mjs').write_bytes(files['/arm.mjs'])
request=dict(schema='turing.browser-supervision.request.v1',layout=v.layout,mode=v.mode,cap=8,pressure_mib=v.pressure,rss_limit_bytes=v.rss_mib*1048576,deadline_ms=v.deadline_ms,sampling_interval_ms=50,catalog=cfg['binding']['catalog'],source=cfg['binding']['source'],oracle=cfg['oracleHash'],manifest=cfg['manifestFileHash'],module=cfg['binding']['kernel'],served_sha256=sha(inventory),execution_authorized=False)
(out/'request.json').write_bytes(enc(request))
done=threading.Event();lock=threading.Lock();result={};report_ns=None;report_raw=None
class H(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  path=urllib.parse.urlsplit(self.path).path
  if path not in files:self.send_error(404);return
  b=files[path];self.send_response(200);self.send_header('Content-Length',str(len(b)));self.send_header('Content-Type','text/javascript' if path.endswith(('.js','.mjs')) else mimetypes.guess_type(path)[0] or 'application/octet-stream');self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:");self.end_headers()
  try:self.wfile.write(b)
  except (BrokenPipeError,ConnectionResetError):pass
 def do_POST(self):
  global report_ns,report_raw
  with lock:
   n=int(self.headers.get('Content-Length','0'))
   if self.path!='/report/'+nonce or done.is_set() or not 1<=n<=2000000:self.send_error(400);return
   try:
    raw=self.rfile.read(n);r=json.loads(raw);assert isinstance(r,dict)
   except Exception:self.send_error(400);return
   report_raw=raw;result.update(r);report_ns=time.monotonic_ns();self.send_response(204);self.end_headers();done.set()
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=srv.serve_forever,daemon=True).start()
def members(pgid):
 raw=subprocess.check_output(['ps','-e','-o','pid=,ppid=,pgid=,rss=,stat='],text=True)
 rows=[line.split() for line in raw.splitlines() if len(line.split())==5]
 # Only the isolated process group created by this invocation.
 return [(int(pid),int(rss)*1024,stat) for pid,ppid,group,rss,stat in rows if int(group)==pgid and not stat.startswith('Z')]
expected_cgroup=pathlib.Path('/proc/self/cgroup').read_text().strip();assert '/turing-040-' in expected_cgroup
samples=[];reason='unexpected';cleanup=False;started=time.monotonic_ns();browser_exit=None
try:
 with tempfile.TemporaryDirectory(prefix='turing-038-') as profile,(out/'firefox.log').open('xb') as log:
  proc=subprocess.Popen(['/usr/local/bin/firefox','--headless','--no-remote','--profile',profile,f'http://127.0.0.1:{srv.server_port}/web/spatial-world.html'],stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
  pgid=proc.pid
  try:
   while True:
    rows=members(pgid);now=time.monotonic_ns();rss=sum(r for _,r,_ in rows);ms=(now-started)//1000000
    checked=0
    for pid,_,_ in rows:
     try: actual=pathlib.Path(f'/proc/{pid}/cgroup').read_text().strip()
     except (FileNotFoundError,ProcessLookupError):continue
     if actual!=expected_cgroup:raise RuntimeError('browser cgroup membership mismatch')
     checked+=1
    samples.append(dict(elapsed_ms=ms,rss_bytes=rss,processes=len(rows),membership_checked=checked,cgroup=expected_cgroup))
    if rss>request['rss_limit_bytes']:reason='rss_sample_limit';break
    if ms>request['deadline_ms']:reason='deadline';break
    if done.is_set():
     if result.get('status')!='PASS':reason='browser_failure';break
     reason='completed';break
    if proc.poll() is not None:reason='early_exit';break
    done.wait(.05)
  finally:
   # Terminate only this invocation's process group. Escalate only if live members remain.
   try:os.killpg(pgid,signal.SIGTERM)
   except ProcessLookupError:pass
   end=time.monotonic()+4
   while members(pgid) and time.monotonic()<end:time.sleep(.05)
   if members(pgid):
    try:os.killpg(pgid,signal.SIGKILL)
    except ProcessLookupError:pass
   proc.wait(timeout=5);browser_exit=proc.returncode
   end=time.monotonic()+3
   while members(pgid) and time.monotonic()<end:time.sleep(.05)
   cleanup=not members(pgid)
finally:srv.shutdown();srv.server_close()
if result:(out/'report.json').write_bytes(report_raw)
(out/'samples.json').write_bytes(enc(samples))
passed=reason=='completed' and cleanup and len(result.get('results',[]))==1
if passed:
 r=result['results'][0];assert (r['layout'],r['cap'],r['mode'])==(v.layout,8,v.mode) and result['pressureMiB']==v.pressure
receipt=dict(schema='turing.browser-supervision.receipt.v1',request_sha256=sha((out/'request.json').read_bytes()),report_sha256=sha((out/'report.json').read_bytes()) if result else None,samples_sha256=sha((out/'samples.json').read_bytes()),outcome='REVIEW' if passed else 'HOLD',reason=reason,cleanup=cleanup,peak_sampled_group_rss_bytes=max(x['rss_bytes'] for x in samples),sample_count=len(samples),elapsed_ms=samples[-1]['elapsed_ms'],browser_exit=browser_exit,source_authenticated=False,execution_authorized=False,rss_scope='sampled sum of isolated browser process-group RSS, shared pages may be counted repeatedly; not a hard memory limit')
(out/'receipt.json').write_bytes(enc(receipt))
print(v.label,json.dumps(receipt),flush=True)
assert cleanup
assert passed==(v.rss_mib==1792 and v.deadline_ms==20000)
