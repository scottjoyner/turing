import pathlib,json,hashlib
p=pathlib.Path.cwd();raw=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode();sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
q=json.loads((p/'signed-review.json').read_bytes());test=json.loads((p/'qualification.json').read_bytes())
bf='schema custody host_class nonce issued expires capacity fixture_only execution_authorized'.split()
gf='schema custody budget proposal decision scope limits issued expires fixture_only execution_authorized'.split()
def typed(x,fields):return dict(body={k:x['body'][k] for k in fields},signature=x['signature'])
n=0;counts={}
for s in test['scenarios']:
 idx=s['case'];c=q['scenarios'][idx];b=typed(c['budget'],bf);v=b['body'];grants=sorted([typed(g,gf) for g in c['grants']],key=lambda g:g['body']['proposal'])
 bid=dom('turing/reservation-budget-id/v1',b);gen=dom('turing/fixture-reservation-lifecycle-genesis/v1',[bid,v['custody'],q['capacity_pin'],q['approval_pin'],grants])
 data=(p/'accounts'/str(idx)/'account.jsonl').read_bytes();lines=data.splitlines();assert lines[0].decode()==gen==s['genesis'] and sha(data)==s['ledger_sha256']
 byid={g['body']['proposal']:g['body'] for g in grants};entries={};head=gen;total=[0,0,0];last=v['issued']
 for i,line in enumerate(lines[1:],1):
  f=json.loads(line);x=f['body'];kind,e=next(iter(x['event'].items()));pid=e['proposal'];at=e['at'];assert last<=at<=v['expires']+300;last=at
  if kind=='Submit':
   g=byid[pid];assert pid not in entries and g['issued']<=at<min(g['expires'],v['expires'])
   charge=[g['limits'][0],g['limits'][2],1];nxt=[a+b for a,b in zip(total,charge)]
   fit=all(a<=b for a,b in zip(nxt,v['capacity'][:3])) and g['limits'][3]<=v['capacity'][3]
   phase='ACTIVE_REVIEW' if fit else 'HOLD_CAPACITY';delta=charge if fit else [0,0,0];expiry=min(at+g['limits'][3],g['expires'],v['expires']) if fit else None
   if fit:total=nxt
   entries[pid]=dict(phase=phase,charge=delta,charge_head=f['head'] if fit else None,expires=expiry)
  else:
   assert kind in ('Release','Expire');entry=entries[pid];assert entry['phase']=='ACTIVE_REVIEW' and e['charge_head']==entry['charge_head']
   expiry=entry['expires'];assert (at<expiry if kind=='Release' else at>=expiry)
   delta=[-a for a in entry['charge']];total=[a+b for a,b in zip(total,delta)];phase='RELEASED' if kind=='Release' else 'EXPIRED';entry['phase']=phase
  assert all(0<=a<=b for a,b in zip(total,v['capacity'][:3]))
  assert total==[sum(z['charge'][j] for z in entries.values() if z['phase']=='ACTIVE_REVIEW') for j in range(3)]
  expected=dict(revision=i,previous=head,event=x['event'],disposition=phase,delta=delta,total=total,lease_expires=expiry,fixture_only=True,capacity_reserved=False,execution_authorized=False,admission='HOLD')
  assert x==expected and raw(f)==line;head=dom('turing/fixture-reservation-lifecycle-frame/v1',expected);assert f['head']==head and f==s['frames'][i-1]
  n+=1;counts[phase]=counts.get(phase,0)+1
 assert s['final']['total']==total==[0,0,0] and s['final']['head']==head and s['final']['entries']==entries and s['final']['last_at']==last and s['final']['revision']==len(lines)-1
 assert not s['final']['capacity_reserved'] and not s['final']['execution_authorized']
assert n==33 and counts==test['counts'] and len(test['controls'])==50
assert sha((p/'ledger/inventory.jsonl').read_bytes())=='1160a56358335dc804ae242c0e6af59653aacda4f7068c858ef2fbc57cdaae90'
print(json.dumps(dict(status='PASS',genesis_commitments=4,frame_commitments=n,capacity_invariants=n,terminal_zero_ledgers=4,counts=counts,admission='HOLD'),indent=2))
