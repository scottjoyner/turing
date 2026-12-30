"""Run the synthetic transport fixture in a locally installed browser.
Only bind loopback; do not disable browser security or use a real profile.
"""
import base64
import http.server
import json
import pathlib
import subprocess
import sys
import tempfile
import time

wasm, browser, evidence = map(pathlib.Path, sys.argv[1:4])
evidence.mkdir(parents=True, exist_ok=True)
js = pathlib.Path(__file__).with_name("transport_check.js").read_text()
payload = base64.b64encode(wasm.read_bytes()).decode("ascii")
page = (
    '<!doctype html><meta charset="utf-8"><title>Studio synthetic qualification</title>'
    '<pre id="result">PENDING</pre><script>' + js +
    '\ntransportCheck(Uint8Array.from(atob("' + payload +
    '"), c=>c.charCodeAt(0))).then(report).catch(e=>report({status:"FAIL",error:String(e)}));'
    'function report(r){document.querySelector("#result").textContent=JSON.stringify(r);'
    'fetch("/result",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(r)});}</script>'
).encode()
result = None
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)
    def do_POST(self):
        global result
        if self.path != "/result":
            self.send_error(404)
            return
        n = int(self.headers.get("Content-Length", "0"))
        if not 0 < n <= 4096:
            self.send_error(400)
            return
        result = json.loads(self.rfile.read(n))
        self.send_response(200)
        self.end_headers()

with http.server.HTTPServer(("127.0.0.1",0),Handler) as server:
    server.timeout = 0.25
    with tempfile.TemporaryDirectory(prefix="studio-firefox-",dir=evidence) as profile:
        with (evidence/"firefox-stderr.log").open("w") as log:
            p = subprocess.Popen(
                [str(browser),"--headless","--no-remote","--profile",profile,
                 f"http://127.0.0.1:{server.server_port}/"],
                stdout=log,stderr=log)
            try:
                deadline=time.monotonic()+20
                while result is None and p.poll() is None and time.monotonic()<deadline:
                    server.handle_request()
            finally:
                if p.poll() is None:
                    p.terminate()
                    try:p.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        p.kill();p.wait()
if result is None:
    raise SystemExit("No browser qualification receipt")
(evidence/"browser-transport.log").write_text(json.dumps(result)+"\n")
print(json.dumps(result))
assert result["status"]=="PASS" and result["frames"]==98456
