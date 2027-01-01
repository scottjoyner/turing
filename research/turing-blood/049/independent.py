import pathlib,json,hashlib,subprocess,tempfile
p=pathlib.Path.cwd()
raw=lambda v:json.dumps(v,ensure_ascii=False,separators=(',',':')).encode()
sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
hraw=(p/'scenario-history.json').read_bytes();h=json.loads(hraw);q=json.loads((p/'qualification.json').read_bytes())
assert sha(hraw)=='8b3b074699bfee75a22d44a338e392f5047fedc0c22efa95ab45b52746ff33d3'
chain=json.loads((p/'checkpoint-chain.json').read_bytes());key=bytes.fromhex((p/'public.hex').read_text())
assert sha(key)==q['key_pin'] and len(chain)==38
accounts={}
for i in (3,5,6,7):
 b=(p/'accounts'/str(i)/'account.jsonl').read_bytes();accounts[b.splitlines()[0].decode()]=b
scope=dom('turing/fixture-registry-scope/v1',[h['review_pin'],h['allowed']]);assert scope==h['scope']
s=dict(schema='turing.fixture-registry.v1',scope=scope,review_pin=h['review_pin'],allowed=h['allowed'],revision=0,previous=None,accounts={},alternative_scenarios=True,capacity_reserved=False,execution_authorized=False,admission='HOLD')
states=[s]+[json.loads(r['state_raw']) for r in h['rows']]
prev='0'*64;head=None;prefix_count=0
with tempfile.TemporaryDirectory(prefix='scenario-checkpoint-') as tmp:
 d=pathlib.Path(tmp);(d/'public.der').write_bytes(bytes.fromhex('302a300506032b6570032100')+key)
 for i,(s,a) in enumerate(zip(states,chain)):
  assert s['revision']==i and s['previous']==head
  head=dom('turing/fixture-registry/v1',s)
  assert head==(h['initial'] if i==0 else h['rows'][i-1]['head'])
  for k,v in s['accounts'].items():
   b=accounts[k][:v['prefix_bytes']];assert sha(b)==v['prefix_sha256'] and b.endswith(b'\n');prefix_count+=1
  b=a['body'];assert b['scope']==scope and b['history_pin']==sha(hraw) and b['revision']==i and b['state']==head
  assert b['prefixes']==dom('turing/scenario-prefix-set/v1',s['accounts']) and b['previous']==prev and b['issued']==q['fixture_clock']-37+i
  assert b['alternative_scenarios'] and b['fixture_only'] and not b['capacity_reserved'] and not b['execution_authorized'] and b['admission']=='HOLD'
  (d/'msg').write_bytes(b'turing/scenario-registry-checkpoint/v1\0'+raw(b));(d/'sig').write_bytes(bytes.fromhex(a['signature']))
  subprocess.run(['openssl','pkeyutl','-verify','-pubin','-keyform','DER','-inkey',str(d/'public.der'),'-rawin','-in',str(d/'msg'),'-sigfile',str(d/'sig')],capture_output=True,check=True)
  prev=dom('turing/scenario-registry-anchor/v1',a)
assert prev==q['final_anchor'] and head==h['final'] and raw(states[-1])==(p/'final-registry.json').read_bytes()
print(json.dumps(dict(status='PASS',signatures=38,state_identities=38,prefix_sets=38,individual_prefix_checks=prefix_count,final_anchor=prev,admission='HOLD'),indent=2))
