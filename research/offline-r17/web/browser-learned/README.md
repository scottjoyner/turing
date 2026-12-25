# R25 trained inference worker
Run from research/offline-r17 with Node 22, clang and wasm-ld:
```sh
sh web/tokenizer/build.sh
sh web/transformer-adaptive/build.sh
node web/learned/qualify.mjs
node web/learned/text-qualify.mjs
node web/browser-learned/node-oracle.mjs
node --test web/browser-learned/node-test.mjs
```
For actual browser qualification in an approved sandbox-enabled environment with Python Playwright and Chromium:
```sh
python web/browser-learned/browser-run.py --chromium /usr/bin/chromium
```
Do not bypass browser policy. The browser test is currently unqualified due to administrator-blocked navigation in the local VM. See [R25 evidence](../../evidence/R25-QUALIFICATION.md). The Node worker adapter is a test-only API bridge, not a browser emulator. The loader requires a trusted manifest pin, enforces per-artifact bounds and refuses redirects. The worker is dedicated to a single session and closed on deadline. No hosted Actions requested.
