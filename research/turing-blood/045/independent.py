import pathlib,json,hashlib,subprocess,tempfile
p=pathlib.Path.cwd();raw=lambda v:json.dumps(v,ensure_ascii=False,separators=(',',':')).encode();sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
q=json.loads((p/'qualification.json').read_bytes());assert q['status']=='PASS' and q['fixture_only'] and q['admission']=='HOLD'
clock=int((p/'fixture-clock.txt').read_text());ledger=(p/'ledger/inventory.jsonl').read_bytes();assert sha(ledger)=='1160a56358335dc804ae242c0e6af59653aacda4f7068c858ef2fbc57cdaae90'
state=json.loads((p/'custody/state.json').read_bytes());cp=dom('turing/anchor-custody/v1',state);assert cp=='602bdc74c60ccf6a2b124f1dfe566e0782f25000783b5c46c754e731c73176d0'
root=dom('turing/inventory/evidence/v1',[sha((p/'bundle.json').read_bytes()),sha((p/'result.json').read_bytes())]);head=dom('turing/inventory/genesis/v1',root);entries={}
for i,line in enumerate(ledger.splitlines(),1):
 f=json.loads(line);assert raw(f)==line and f['previous']==head and f['revision']==i
 head=dom('turing/inventory/frame/v1',[i,head,f['event']]);assert head==f['head']
 kind,v=next(iter(f['event'].items()))
 if kind=='Submit':entries[dom('turing/inventory/proposal/v1',[root,v['proposal']])]=dict(proposal=v['proposal'],phase='Awaiting')
 elif kind=='Claim':entries[v['id']]['phase']='Claimed'
 else:entries[v['id']]['phase']='Recorded' if v['record'] else 'Interrupted'
assert head==state['head'] and state['revision']==96 and len(entries)==32
recorded={k:v['proposal'] for k,v in entries.items() if v['phase']=='Recorded'};assert len(recorded)==16
# Rust signs typed structs in declaration order; serde_json Value output sorts keys.
# Reconstruct the exact signed typed serialization, not the presentation order.
budget_fields='schema custody host_class nonce issued expires capacity fixture_only execution_authorized'.split()
grant_fields='schema custody budget proposal decision scope limits issued expires fixture_only execution_authorized'.split()
def typed(obj,fields):
 assert set(obj['body'])==set(fields) and set(obj)=={'body','signature'}
 return {'body':{k:obj['body'][k] for k in fields},'signature':obj['signature']}
n=0;fits=[];checks=0
with tempfile.TemporaryDirectory(prefix='reservation-verify-') as tmp:
 d=pathlib.Path(tmp)
 for role in ['capacity','approval']:
  k=bytes.fromhex(q[role+'_public']);assert sha(k)==q[role+'_pin']
  (d/(role+'.der')).write_bytes(bytes.fromhex('302a300506032b6570032100')+k)
 assert q['capacity_public']!=q['approval_public']
 def verify(obj,role,domain):
  global n
  (d/'msg').write_bytes(domain.encode()+b'\0'+raw(obj['body']));(d/'sig').write_bytes(bytes.fromhex(obj['signature']))
  subprocess.run(['openssl','pkeyutl','-verify','-pubin','-keyform','DER','-inkey',str(d/(role+'.der')),'-rawin','-in',str(d/'msg'),'-sigfile',str(d/'sig')],check=True,capture_output=True);n+=1
 for s in q['scenarios']:
  b=typed(s['budget'],budget_fields);v=b['body'];verify(b,'capacity','turing/reservation-budget-review/v1')
  assert v['custody']==cp and v['fixture_only'] and not v['execution_authorized'] and v['issued']<=clock<v['expires']
  bid=dom('turing/reservation-budget-id/v1',b);total=[0,0,0];rows=[]
  assert len(s['grants'])==16 and {g['body']['proposal'] for g in s['grants']}==set(recorded)
  for g in sorted(s['grants'],key=lambda g:g['body']['proposal']):
   g=typed(g,grant_fields);verify(g,'approval','turing/reservation-grant-review/v1');x=g['body'];prop=recorded[x['proposal']]
   assert x['custody']==cp and x['budget']==bid and x['decision']==prop['decision_sha256'] and x['scope']==prop['scope'] and x['limits']==prop['qualified_limits']
   assert x['fixture_only'] and not x['execution_authorized'] and v['issued']<=x['issued']<=clock<x['expires']<=v['expires']
   assert x['limits'][1]==0
   charge=[x['limits'][0],x['limits'][2],1];nxt=[a+b for a,b in zip(total,charge)]
   fit=all(a<=b for a,b in zip(nxt,v['capacity'][:3])) and x['limits'][3]<=v['capacity'][3]
   if fit:total=nxt
   rows.append(dict(proposal=x['proposal'],disposition='FIT_REVIEW' if fit else 'HOLD_CAPACITY',charged=charge if fit else [0,0,0]));checks+=1
  plan=s['plan'];assert plan['budget']==bid and plan['custody']==cp and plan['rows']==rows and plan['hypothetical_total']==total
  assert plan['fixture_only'] and plan['admission']=='HOLD' and not any(plan[k] for k in ['execution_authorized','capacity_reserved','source_authenticated'])
  fits.append(sum(r['disposition']=='FIT_REVIEW' for r in rows));assert fits[-1]==s['fit']
assert fits==[0,1,2,4,8,2,2,0,16] and n==153 and checks==144
print(json.dumps(dict(status='PASS',signature_checks=n,proposal_checks=checks,scenario_counts=fits,fit_reviews=sum(fits),capacity_holds=checks-sum(fits),ledger_sha256=sha(ledger),admission='HOLD'),indent=2))
