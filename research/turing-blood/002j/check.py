import json,hashlib,pathlib,sys
w=pathlib.Path(sys.argv[1]);v=json.loads((w/'evidence/results.json').read_bytes());src=json.loads(pathlib.Path(sys.argv[2]).read_bytes());enc=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode();h=lambda d,x:hashlib.sha256(d.encode()+b'\0'+enc(x)).hexdigest()
keys='schema proposal id revision phase claim terminal_at previous execution_authorized capacity_reserved source_authenticated verdict_reuse_authorized admission'.split();pk='bundle world catalog source module kernel_peak_cap sampled_rss_cap elapsed_cap_ms require_dom'.split();ck='worker at expires identity'.split();counts=0
for i,row in enumerate(v['rows']):
 for j,s in enumerate(row['states']):
  a={k:s[k] for k in keys};p=s['proposal'];a['proposal']={'policy':{k:p['policy'][k] for k in pk},'request':p['request'],'result':p['result']};assert a['proposal']=={k:src['rows'][i][k] for k in ('policy','request','result')};assert h('magnitude/turing-review-proposal/v1',a['proposal'])==s['id'];assert s['revision']==j and s['previous']==(row['heads'][j-1] if j else None);assert s['admission']=='HOLD' and not any(s[k] for k in ('execution_authorized','capacity_reserved','source_authenticated','verdict_reuse_authorized'))
  if s['claim']:
   c=a['claim']={k:s['claim'][k] for k in ck};assert h('magnitude/turing-review-claim/v1',[s['id'],c['worker'],c['at'],c['expires']])==c['identity']
  assert h('magnitude/turing-review-state/v1',a)==row['heads'][j];counts+=1
  if j==2:assert enc(a)==row['final_bytes'].encode()==(w/'ledgers'/f'case-{i:02}'/'state.json').read_bytes()
assert counts==72 and v['controls']==336;s=dict(status='PASS',cases=24,transitions=48,state_hashes=counts,recorded=v['recorded'],interrupted=v['interrupted'],refusals=v['controls'],admission='HOLD',execution_authorized=False);(w/'evidence/qualification.json').write_text(json.dumps(s,indent=2)+'\n');print(json.dumps(s))
