#!/usr/bin/env python3
"""Local, loopback-only test server; never serve untrusted content with sandbox disabled."""
import argparse, functools, hashlib, http.server, json, pathlib, threading
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('--chromium',default='/usr/bin/chromium');p.add_argument('--allow-unsandboxed-local-test',action='store_true');a=p.parse_args()
root=pathlib.Path(__file__).resolve().parent.parent
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
pin=sha(root/'learned/manifest.json');oracle=sha(root/'browser-learned/oracle.json')
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store');super().end_headers()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=a.chromium,headless=True,chromium_sandbox=not a.allow_unsandboxed_local_test)
        try:
            page=browser.new_page();origin=f'http://127.0.0.1:{server.server_port}'
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
            page.goto(origin+'/browser-learned/qualify.html?pin='+pin+'&oracle='+oracle)
            page.wait_for_function('window.report !== undefined',timeout=30000)
            report=page.evaluate('window.report');report['browser']=browser.version;report['sandbox_requested']=not a.allow_unsandboxed_local_test
            print(json.dumps(report,indent=2));assert report['status']=='PASS',report
        finally:browser.close()
finally:server.shutdown();server.server_close()
