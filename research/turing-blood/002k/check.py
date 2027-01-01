import json,hashlib,pathlib,sys
w=pathlib.Path(sys.argv[1]);r=json.loads((w/'evidence/results.json').read_bytes());enc=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode();h=lambda d,x:hashlib.sha256(d.encode()+b'\0'+enc(x)).hexdigest();sk='schema proposal id revision phase claim terminal_at previous execution_authorized capacity_reserved source_authenticated verdict_reuse_authorized admission'.split();pk='bundle world catalog source module kernel_peak_cap sampled_rss_cap elapsed_cap_ms require_dom'.split();ck='worker at expires identity'.split()
def state(s):
 a={k:s[k] for k in sk};p=s['proposal'];a['proposal']={'policy':{k:p['policy'][k] for k in pk},'request':p['request'],'result':p['result']}
 if s['claim']:a['claim']={k:s['claim'][k] for k in ck}
 assert h('magnitude/turing-review-proposal/v1',a['proposal'])==a['id'];assert a['admission']=='HOLD' and not any(a[k] for k in ('execution_authorized','capacity_reserved','source_authenticated','verdict_reuse_authorized'));return a
prior={};checks=0
for i,v in enumerate(r['snapshots']):
 entries={k:state(s) for k,s in sorted(v['entries'].items())};a={'schema':v['schema'],'revision':v['revision'],'previous':v['previous'],'entries':entries};assert v['revision']==i and v['previous']==(r['heads'][i-1] if i else None);assert h('magnitude/turing-review-inventory/v1',a)==r['heads'][i];checks+=1
 if i:
  diff=[k for k in entries if entries[k]!=prior.get(k)];assert len(diff)==1 and set(prior)<=set(entries);k=diff[0];s=entries[k];old=prior.get(k);assert s['revision']==(old['revision']+1 if old else 0);assert s['previous']==(h('magnitude/turing-review-state/v1',old) if old else None)
 prior=entries
assert enc(a)==(w/'inventory/inventory.json').read_bytes() and checks==97 and r['recoveries']==2 and len(prior)==32
s=dict(status='PASS',entries=32,transitions=96,inventory_hashes=checks,actual_process_exit_recoveries=2,refusals=r['refusals'],recorded=r['recorded'],interrupted=r['interrupted'],admission='HOLD',execution_authorized=False);(w/'evidence/qualification.json').write_text(json.dumps(s,indent=2)+'\n');print(json.dumps(s))
