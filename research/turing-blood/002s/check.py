import json,hashlib,pathlib,sys,subprocess,tempfile
w=pathlib.Path(sys.argv[1]);v=json.loads((w/'evidence/results.json').read_bytes());raw=(w/'registry-history.json').read_bytes();hist=json.loads(raw);chain=json.loads((w/'evidence/chain.json').read_bytes());enc=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode();sha=lambda b:hashlib.sha256(b).hexdigest();h=lambda d,x:sha(d.encode()+b'\0'+enc(x));assert sha(raw)==v['history_pin'];scope=h('turing/fixture-registry-scope/v1',[hist['review_pin'],hist['allowed']]);assert scope==v['scope'];s=dict(schema='turing.fixture-registry.v1',scope=scope,review_pin=hist['review_pin'],allowed=hist['allowed'],revision=0,previous=None,accounts={},alternative_scenarios=True,capacity_reserved=False,execution_authorized=False,admission='HOLD');heads=[h('turing/fixture-registry/v1',s)];assert heads[0]==hist['initial'];n=0;accounts={}
for case in [3,5,6,7]:
 data=(w/f'prefix-{case}'/'account.jsonl').read_bytes();lines=data.splitlines(keepends=True);gen=lines[0].strip().decode();head=gen;total=[0,0,0];prefix=b''
 for i,line in enumerate(lines):
  prefix+=line
  if i:
   f=json.loads(line);b=f['body'];assert b['revision']==i and b['previous']==head;head=h('turing/fixture-reservation-lifecycle-frame/v1',b);assert head==f['head'];total=[a+d for a,d in zip(total,b['delta'])];assert total==b['total'] and all(x>=0 for x in total);assert b['fixture_only'] and not b['capacity_reserved'] and not b['execution_authorized'] and b['admission']=='HOLD'
  accounts[gen]=dict(genesis=gen,revision=i,head=head,prefix_sha256=sha(prefix),prefix_bytes=len(prefix),total=list(total));n+=1;s.update(revision=n,previous=heads[-1],accounts=dict(sorted(accounts.items())));heads.append(h('turing/fixture-registry/v1',s));row=hist['rows'][n-1];assert row['head']==heads[-1] and row['state']==s and row['state_raw'].encode()==enc(s)
 assert total==[0,0,0]
assert n==37 and heads[-1]==v['final_registry'] and enc(s)==(w/'registry-final.json').read_bytes();key=bytes.fromhex((w/'evidence/public.hex').read_text());assert sha(key)==v['key_pin'];prior='0'*64
with tempfile.TemporaryDirectory() as t:
 t=pathlib.Path(t);(t/'key.der').write_bytes(bytes.fromhex('302a300506032b6570032100')+key)
 assert len(chain)==6
 for rev,x in zip([0,8,16,24,32,37],chain):
  b=x['body'];assert b['revision']==rev and b['registry']==heads[rev] and b['scope']==scope and b['history_pin']==v['history_pin'] and b['previous']==prior and b['alternative_scenarios'] and not b['execution_authorized'] and not b['capacity_reserved'] and b['admission']=='HOLD';(t/'msg').write_bytes(b'turing/fixture-registry-checkpoint/v1\0'+enc(b));(t/'sig').write_bytes(bytes.fromhex(x['signature']));subprocess.run(['openssl','pkeyutl','-verify','-pubin','-inkey',str(t/'key.der'),'-keyform','DER','-rawin','-in',str(t/'msg'),'-sigfile',str(t/'sig')],check=True,capture_output=True);prior=h('turing/fixture-registry-checkpoint-id/v1',x)
assert prior==v['anchor'] and v['refusals']==12;assert 0<=v['fixture_now']-chain[-1]['body']['issued']<=300
q=dict(status='PASS',historical_states=38,account_frames=33,prefixes=37,checkpoints=6,independent_signatures=6,independent_checkpoint_ids=6,refusals=12,anchor=prior,key_pin=v['key_pin'],scope=scope,history_pin=v['history_pin'],final_registry=heads[-1],admission='HOLD',execution_authorized=False);(w/'evidence/qualification.json').write_text(json.dumps(q,indent=2)+'\n');print(json.dumps(q))
