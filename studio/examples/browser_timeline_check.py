"""Serve only synthetic fixture files on loopback, launch a temporary Firefox
profile without disabling browser security, and collect an actual test receipt."""
import http.server
import json
import pathlib
import subprocess
import sys
import tempfile
import time

web, browser, evidence = map(pathlib.Path, sys.argv[1:4])
evidence.mkdir(parents=True, exist_ok=True)
test = pathlib.Path(__file__).with_name("timeline_check.js").read_bytes()
index = (web / "index.html").read_bytes().replace(
    b"</body>", b'<script src="/timeline_check.js"></script></body>')
assets = {
    "/": ("text/html; charset=utf-8", index),
    "/studio.js": ("application/javascript", (web/"studio.js").read_bytes()),
    "/studio.css": ("text/css", (web/"studio.css").read_bytes()),
    "/studio_transport.wasm": ("application/wasm", (web/"studio_transport.wasm").read_bytes()),
    "/timeline_check.js": ("application/javascript", test),
}
result = None
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in assets:
            self.send_error(404)
            return
        mime, data = assets[self.path]
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        global result
        if self.path != "/result":
            self.send_error(404)
            return
        n = int(self.headers.get("Content-Length", "0"))
        if not 0 < n <= 8192:
            self.send_error(400)
            return
        result = json.loads(self.rfile.read(n))
        self.send_response(200)
        self.end_headers()

with http.server.HTTPServer(("127.0.0.1",0),Handler) as server:
    server.timeout = .25
    with tempfile.TemporaryDirectory(prefix="studio-timeline-",dir=evidence) as profile:
        with (evidence/"firefox-stderr.log").open("w") as log:
            p = subprocess.Popen([str(browser),"--headless","--no-remote","--profile",profile,
                f"http://127.0.0.1:{server.server_port}/"],stdout=log,stderr=log)
            try:
                end=time.monotonic()+30
                while result is None and p.poll() is None and time.monotonic()<end:
                    server.handle_request()
            finally:
                if p.poll() is None:
                    p.terminate()
                    try: p.wait(timeout=5)
                    except subprocess.TimeoutExpired: p.kill();p.wait()
if result is None:
    raise SystemExit("No timeline browser receipt")
(evidence/"timeline-result.json").write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps(result))
assert result["status"]=="PASS"
