import pathlib,json,hashlib
p=pathlib.Path.cwd()
raw=lambda v:json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
dom=lambda d,v:hashlib.sha256(d.encode()+b'\0'+raw(v)).hexdigest()
q=json.loads((p/'anchor-qualification.json').read_bytes());chain=json.loads((p/'checkpoint-chain.json').read_bytes());r=json.loads((p/'qualification.json').read_bytes())
assert len(chain)==len(r['states'])==38
prev='0'*64
for i,(a,row) in enumerate(zip(chain,r['states'])):
 b=a['body'];s=row['state'];assert s['revision']==i and s['previous_state']==prev
 assert s['scope']==b['scope']==q['scope'] and s['history_pin']==b['history_pin'] and s['key_pin']==q['key_pin'] and s['chain_tip']==q['final_anchor']
 assert s['checkpoint']==dom('turing/scenario-registry-anchor/v1',a) and s['registry_state']==b['state'] and s['prefixes']==b['prefixes']
 assert s['alternative_scenarios'] and s['fixture_only'] and not s['capacity_reserved'] and not s['execution_authorized'] and s['admission']=='HOLD'
 prev=dom('turing/scenario-custody/v1',s);assert prev==row['pin']
assert prev==r['final_pin'] and (p/'custody/state.json').read_bytes()==raw(r['states'][-1]['state']) and not (p/'custody/state.next').exists()
assert r['recoveries']==[[8,'durable stage',77],[24,'durable publication',78]] and r['idempotent_replays']==38 and len(r['controls'])==304
print(json.dumps(dict(status='PASS',custody_commitments=38,checkpoint_bindings=38,final_pin=prev,final_bytes_exact=True,admission='HOLD'),indent=2))
