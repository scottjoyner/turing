import pathlib,json,hashlib,subprocess,tempfile
p=pathlib.Path.cwd();raw=lambda v:json.dumps(v,separators=(',',':'),ensure_ascii=False).encode();sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
q=json.loads((p/'qualification.json').read_bytes());r=json.loads(q['receipt_raw']);assert raw(r).decode()==q['receipt_raw']
assert dom('turing/composite-research-review/v1',r)==q['identity']
cp=p/'common';journal=(cp/'journal/inventory.jsonl').read_bytes();lines=journal.splitlines(keepends=True);assert len(lines)==96
snap=(cp/'snapshot/snapshot.json').read_bytes();assert snap==(cp/'intent/snapshot.json').read_bytes()==(cp/'published/snapshot.json').read_bytes()
s=json.loads(snap);assert sha(snap)==r['recovered_snapshot_sha256'] and dom('turing/common-projection/v1',s['projection'])==r['common']['projection'] and dom('turing/common-snapshot/v1',s)==r['common']['storage']
assert s['journal_head']==r['common']['journal_head']
rec=json.loads((cp/'recovery.json').read_bytes());assert rec['anchor']==r['common']['anchor'] and rec['next']==r['common']['storage'] and rec['journal_sha256']==sha(journal)
common=json.loads((cp/'chain.json').read_bytes());scenario=json.loads((p/'checkpoint-chain.json').read_bytes());assert len(common)==13 and len(scenario)==38
h=json.loads((p/'scenario-history.json').read_bytes());a=json.loads((p/'custody/state.json').read_bytes());b=json.loads((p/'scenario-alt/custody.json').read_bytes())
assert dom('turing/scenario-custody/v1',a)==r['custody_a'] and dom('turing/scenario-custody-state/v1',b)==r['custody_b']
assert a['checkpoint']==b['anchor']==r['scenario_anchor'] and a['registry_state']==b['registry']==r['scenario_registry']==h['final'] and a['prefixes']==b['prefixes']==r['scenario_prefixes']
assert a['scope']==b['scope']==r['scenario_scope']==h['scope'] and a['history_pin']==b['history_pin']==r['scenario_history']==sha((p/'scenario-history.json').read_bytes())
checks=0
with tempfile.TemporaryDirectory(prefix='composite-review-') as tmp:
 d=pathlib.Path(tmp)
 for chain,keyfile,domain,id_domain,tip in [(common,cp/'public.hex','turing/common-checkpoint/v1','turing/common-checkpoint-id/v1',r['common']['anchor']),(scenario,p/'public.hex','turing/scenario-registry-checkpoint/v1','turing/scenario-registry-anchor/v1',r['scenario_anchor'])]:
  key=bytes.fromhex(keyfile.read_text());(d/'public.der').write_bytes(bytes.fromhex('302a300506032b6570032100')+key)
  prev='0'*64
  for x in chain:
   body=x['body'];assert body['previous']==prev and not body['execution_authorized'] and not body['capacity_reserved'] and body['admission']=='HOLD'
   if chain is common:assert body['ledger_prefix']==sha(b''.join(lines[:body['revision']]))
   (d/'msg').write_bytes(domain.encode()+b'\0'+raw(body));(d/'sig').write_bytes(bytes.fromhex(x['signature']))
   subprocess.run(['openssl','pkeyutl','-verify','-pubin','-keyform','DER','-inkey',str(d/'public.der'),'-rawin','-in',str(d/'msg'),'-sigfile',str(d/'sig')],check=True,capture_output=True)
   prev=dom(id_domain,x);checks+=1
  assert prev==tip
assert r['alternative_scenarios'] and r['distinct_custody_encodings'] and not any(r[k] for k in ('atomic_cross_store','source_authenticated','capacity_reserved','execution_authorized')) and r['admission']=='HOLD'
assert len(q['controls'])==10 and q['replays']==2
print(json.dumps(dict(status='PASS',signatures=checks,composite_identity=q['identity'],snapshot_copies=3,distinct_custody_identities=2,admission='HOLD'),indent=2))
