import pathlib,json,hashlib
p=pathlib.Path.cwd();raw=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode();sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
q=json.loads((p/'signed-review.json').read_bytes());test=json.loads((p/'qualification.json').read_bytes())
bf='schema custody host_class nonce issued expires capacity fixture_only execution_authorized'.split()
gf='schema custody budget proposal decision scope limits issued expires fixture_only execution_authorized'.split()
def typed(x,fields):return dict(body={k:x['body'][k] for k in fields},signature=x['signature'])
n=0
for s in test['scenarios']:
 idx=s['case'];c=q['scenarios'][idx];b=typed(c['budget'],bf);v=b['body'];grants=sorted([typed(g,gf) for g in c['grants']],key=lambda g:g['body']['proposal'])
 bid=dom('turing/reservation-budget-id/v1',b);gen=dom('turing/fixture-reservation-ledger-genesis/v1',[bid,v['custody'],q['capacity_pin'],q['approval_pin'],grants])
 data=(p/'accounts'/str(idx)/'account.jsonl').read_bytes();lines=data.splitlines();assert lines[0].decode()==gen==s['genesis'] and sha(data)==s['ledger_sha256']
 byid={g['body']['proposal']:g['body'] for g in grants};seen=set();head=gen;total=[0,0,0]
 for i,line in enumerate(lines[1:],1):
  f=json.loads(line);x=f['body'];id=x['proposal'];assert id in byid and id not in seen;seen.add(id)
  g=byid[id];charge=[g['limits'][0],g['limits'][2],1];nxt=[a+b for a,b in zip(total,charge)]
  fit=all(a<=b for a,b in zip(nxt,v['capacity'][:3])) and g['limits'][3]<=v['capacity'][3]
  if fit:total=nxt
  expected=dict(revision=i,previous=head,proposal=id,disposition='FIT_REVIEW' if fit else 'HOLD_CAPACITY',charged=charge if fit else [0,0,0],total=total,fixture_only=True,capacity_reserved=False,execution_authorized=False,admission='HOLD')
  assert x==expected and raw(f)==line
  head=dom('turing/fixture-reservation-ledger-frame/v1',expected);assert f['head']==head and f==s['frames'][i-1];n+=1
 assert seen==set(byid) and s['final']['total']==total and s['final']['head']==head and s['final']['revision']==16
 assert not s['final']['capacity_reserved'] and not s['final']['execution_authorized']
assert n==64 and len(test['controls'])==96
assert sha((p/'ledger/inventory.jsonl').read_bytes())=='1160a56358335dc804ae242c0e6af59653aacda4f7068c858ef2fbc57cdaae90'
print(json.dumps(dict(status='PASS',genesis_commitments=4,frame_commitments=n,independent_capacity_checks=n,final_totals=[s['final']['total'] for s in test['scenarios']],admission='HOLD'),indent=2))
