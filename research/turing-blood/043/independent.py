import pathlib,json,hashlib,subprocess,tempfile
p=pathlib.Path.cwd()
raw=lambda v:json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda name,v:sha(name.encode()+b'\0'+raw(v))
b=(p/'ledger/inventory.jsonl').read_bytes()
assert sha(b)=='1160a56358335dc804ae242c0e6af59653aacda4f7068c858ef2fbc57cdaae90'
lines=b.splitlines(keepends=True)
root=dom('turing/inventory/evidence/v1',[sha((p/'bundle.json').read_bytes()),sha((p/'result.json').read_bytes())])
genesis=dom('turing/inventory/genesis/v1',root)
a=p/'anchor-fixture';key=bytes.fromhex((a/'public.hex').read_text())
assert sha(key)==(a/'key-pin.txt').read_text()
chain=json.loads((a/'chain.json').read_bytes());assert len(chain)==13
prev='0'*64
with tempfile.TemporaryDirectory(prefix='anchor-verify-') as tmp:
 d=pathlib.Path(tmp);(d/'public.der').write_bytes(bytes.fromhex('302a300506032b6570032100')+key)
 for i,x in enumerate(chain):
  v=x['body'];r=i*8;assert v['revision']==r and v['previous_anchor']==prev and v['evidence_genesis']==genesis
  assert v['ledger_sha256']==sha(b''.join(lines[:r]))
  assert v['head']==(json.loads(lines[r-1])['head'] if r else genesis)
  assert v['admission']=='HOLD' and not v['execution_authorized'] and not v['capacity_reserved']
  (d/'msg').write_bytes(b'turing/inventory-anchor/v1\0'+raw(v));(d/'sig').write_bytes(bytes.fromhex(x['signature']))
  subprocess.run(['openssl','pkeyutl','-verify','-pubin','-keyform','DER','-inkey',str(d/'public.der'),'-rawin','-in',str(d/'msg'),'-sigfile',str(d/'sig')],capture_output=True,check=True)
  prev=dom('turing/inventory-anchor-id/v1',x)
assert prev==(a/'anchor-pin.txt').read_text()
r=json.loads((p/'recovery-1.json').read_bytes());assert r==json.loads((p/'recovery-2.json').read_bytes()) and r['anchor']==prev and r['revision']==96 and not r['source_authenticated']
print(json.dumps(dict(status='PASS',openssl_signatures=13,anchor_commitments=13,prefix_commitments=13,ledger_sha256=sha(b),final_anchor=prev,replays=2,admission='HOLD'),indent=2))
