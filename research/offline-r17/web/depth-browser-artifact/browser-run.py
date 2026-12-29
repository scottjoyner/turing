#!/usr/bin/env python3
"""Serve only the synthetic qualification files on loopback. Keep browser sandbox enabled."""
import argparse, hashlib, http.server, json, pathlib, resource, subprocess, tempfile, threading
from html.parser import HTMLParser

class Report(HTMLParser):
    def __init__(self):
        super().__init__(); self.active=False; self.parts=[]
    def handle_starttag(self, tag, attrs):
        if tag=='pre' and ('id','report') in attrs: self.active=True
    def handle_endtag(self, tag):
        if tag=='pre': self.active=False
    def handle_data(self, data):
        if self.active: self.parts.append(data)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--chromium',required=True)
    p.add_argument('--fixture',required=True)
    p.add_argument('--receipt-pin',required=True)
    a=p.parse_args()
    root=pathlib.Path(__file__).resolve().parent
    fixture=pathlib.Path(a.fixture)
    if fixture.stat().st_size>200000: raise ValueError('fixture size')
    raw=fixture.read_bytes()
    f=json.loads(raw)
    if len(a.receipt_pin)!=64 or any(c not in '0123456789abcdef' for c in a.receipt_pin) or f['receiptPin']!=a.receipt_pin: raise ValueError('receipt pin')
    files={'/qualify.html':('text/html', (root/'qualify.html').read_bytes()),
           '/artifact.mjs':('text/javascript',(root/'artifact.mjs').read_bytes()),
           '/renderer.mjs':('text/javascript',(root/'renderer.mjs').read_bytes()),
           '/fixture.json':('application/json',raw)}
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            item=files.get(self.path.split('?',1)[0])
            if not item: self.send_error(404);return
            kind,b=item
            self.send_response(200);self.send_header('Content-Type',kind)
            self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store')
            self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'")
            self.end_headers();self.wfile.write(b)
        def log_message(self,*args): pass
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    try:
        with tempfile.TemporaryDirectory(prefix='turing-r56-browser-') as profile:
            cmd=[a.chromium,'--headless','--disable-background-networking','--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom',f'http://127.0.0.1:{server.server_port}/qualify.html?pin={a.receipt_pin}']
            r=subprocess.run(cmd,capture_output=True,text=True,timeout=20)
            print(json.dumps({'browser_exit':r.returncode,'sandbox_requested':True,'fixture_sha256':hashlib.sha256(raw).hexdigest()}))
            if r.stderr: print(r.stderr)
            if r.returncode: return 1
            parser=Report();parser.feed(r.stdout)
            report=json.loads(''.join(parser.parts))
            print(json.dumps(report,sort_keys=True))
            return 0 if report.get('status')=='PASS' else 1
    finally:
        server.shutdown();server.server_close();thread.join(timeout=2)
if __name__=='__main__':raise SystemExit(main())
