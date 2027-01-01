import pathlib,http.server,threading,subprocess,tempfile,json,mimetypes,urllib.parse,sys,os,time
p=pathlib.Path.cwd();root=p/'turing'; files={}
for f in (root/'web').glob('*'):
 if f.is_file() and f.suffix in ('.js','.css','.html'):files['/web/'+f.name]=f.read_bytes()
for f in (root/'research').rglob('*.mjs'):files['/'+str(f.relative_to(root))]=f.read_bytes()
files['/web/spatial-world.html']=files['/web/spatial-world.html'].replace(b'</body>',b'<script type="module" src="/browser.mjs"></script></body>')
pressure=int(os.environ['TURING_PRESSURE_MIB']);assert pressure in (0,32)
files['/browser.mjs']=(p/'browser.mjs').read_bytes().replace(b'__PRESSURE_MIB__',str(pressure).encode());files['/bitmask.wasm']=(p/'bitmask.wasm').read_bytes()
for l in ('xy','xz'):
 for f in (p/'layouts'/l).iterdir():
  if f.name in ('manifest.json','fixture-config.json','oracle.json') or (f.name.startswith('r') and f.suffix=='.bin'):files['/layouts/'+l+'/'+f.name]=f.read_bytes()
done=threading.Event();result={}
class H(http.server.BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  path=urllib.parse.urlsplit(self.path).path
  if path not in files:self.send_error(404);return
  b=files[path];self.send_response(200);self.send_header('Content-Length',str(len(b)));self.send_header('Content-Type','text/javascript' if path.endswith(('.js','.mjs')) else mimetypes.guess_type(path)[0] or 'application/octet-stream');self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:");self.end_headers();self.wfile.write(b)
 def do_POST(self):
  n=int(self.headers.get('Content-Length','0'))
  if self.path!='/report' or done.is_set() or not 1<=n<=2000000:self.send_error(400);return
  result.update(json.loads(self.rfile.read(n)));self.send_response(204);self.end_headers();done.set()
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=s.serve_forever,daemon=True).start()
try:
 with tempfile.TemporaryDirectory(prefix='turing-browser-') as profile,(p/f'firefox-{pressure}.log').open('xb') as log:
  proc=subprocess.Popen(['/usr/local/bin/firefox','--headless','--no-remote','--profile',profile,f'http://127.0.0.1:{s.server_port}/web/spatial-world.html'],stdout=log,stderr=subprocess.STDOUT)
  try:
   peak=0; samples=[];deadline=time.monotonic()+75
   while not done.wait(.1):
    if time.monotonic()>deadline:raise RuntimeError('browser report timeout')
    if proc.poll() is not None:raise RuntimeError('browser exited before report')
    raw=subprocess.check_output(['ps','-e','-o','pid=,ppid=,rss='],text=True)
    rows=[tuple(map(int,line.split())) for line in raw.splitlines() if len(line.split())==3]
    ids={proc.pid}
    for _ in range(16):
     nxt=ids|{pid for pid,ppid,rss in rows if ppid in ids}
     if nxt==ids:break
     ids=nxt
    rss=sum(rss for pid,ppid,rss in rows if pid in ids)*1024
    peak=max(peak,rss);samples.append({'rss_sum_bytes':rss,'process_count':sum(pid in ids for pid,_,_ in rows)})
   result['process_tree_rss_sampled_peak']=peak;result['process_tree_samples']=samples
   result['rss_scope']='summed RSS of sampled Firefox descendant processes; shared pages may be counted repeatedly; not PSS or a hard limit'
  finally:
   proc.terminate()
   try:proc.wait(timeout=10)
   except subprocess.TimeoutExpired:proc.kill();proc.wait()
finally:s.shutdown();s.server_close()
(p/f'browser-result-{pressure}.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({**{k:v for k,v in result.items() if k!='process_tree_samples'},'results':[{k:v for k,v in x.items() if k!='receipt'} for x in result.get('results',[])]}))
assert result['status']=='PASS',result.get('error')
