import pathlib,json,hashlib,sys
root=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);files=['evidence/browser-results.json','evidence/native-browser.json','native-browser/observations.sgj','browser/layouts/xz/manifest.json','browser/layouts/xz/oracle.json']
for mode in ('baseline','decoded'):
 files += [f'browser/runs/{mode}/{f}' for f in ('request.json','receipt.json','report.json','samples.json','served-inventory.json','served-arm.mjs')]+[f'native-browser/{mode}-recovered.json',f'evidence/browser-{mode}.stdout',f'evidence/browser-{mode}.stderr']
raw=dict(schema='turing.kernel-bound-bundle.v1',world='034-TWO-DEPTH',files={f:hashlib.sha256((root/f).read_bytes()).hexdigest() for f in files});out.write_text(json.dumps(raw,separators=(',',':')));print(hashlib.sha256(out.read_bytes()).hexdigest())
