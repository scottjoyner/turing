import pathlib,json,hashlib
p=pathlib.Path.cwd();raw=lambda v:json.dumps(v,separators=(',',':'),ensure_ascii=False).encode();sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,x:sha(d.encode()+b'\0'+raw(x))
chain=json.loads((p/'anchor-fixture/chain.json').read_bytes());q=json.loads((p/'qualification-custody.json').read_bytes())
lines=(p/'ledger/inventory.jsonl').read_bytes().splitlines(keepends=True)
prior='0'*64;ap='0'*64
assert len(q['states'])==len(chain)==13 and len(lines)==96
for i,(a,r) in enumerate(zip(chain,q['states'])):
 b=a['body'];s=r['state'];rev=i*8
 assert b['previous_anchor']==ap and b['revision']==rev
 ap=dom('turing/inventory-anchor-id/v1',a)
 assert s['previous_state']==prior and s['anchor']==ap and s['revision']==rev and s['chain_len']==i+1
 assert s['evidence_genesis']==b['evidence_genesis'] and s['head']==b['head'] and s['issued']==b['issued']
 assert s['key_pin']==sha(bytes.fromhex((p/'anchor-fixture/public.hex').read_text()))
 assert s['admission']=='HOLD' and not any(s[k] for k in ['execution_authorized','capacity_reserved','source_authenticated'])
 prefix=p/'prefixes'/f'{i:02}'/'inventory.jsonl';assert prefix.read_bytes()==b''.join(lines[:rev]) and sha(prefix.read_bytes())==b['ledger_sha256']
 prior=dom('turing/anchor-custody/v1',s);assert prior==r['pin']
assert prior==q['final_pin'] and (p/'custody/state.json').read_bytes()==raw(q['states'][-1]['state'])
assert not (p/'custody/state.next').exists()
assert q['process_exit_recoveries']==[{'revision':32,'boundary':'durable_stage','exit':77},{'revision':64,'boundary':'durable_publication','exit':78}]
assert q['idempotent_replays']==13 and len(q['controls'])==131
print(json.dumps(dict(status='PASS',custody_commitments=13,prefix_commitments=13,final_state_parity=True,final_pin=prior,ledger_sha256=sha(b''.join(lines)),admission='HOLD'),indent=2))
