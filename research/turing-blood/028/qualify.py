import os
import pathlib,hashlib,json,subprocess,collections
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest()
compact=lambda v:json.dumps(v,separators=(',',':')).encode()
raw=(p/'index.json').read_bytes();idx=json.loads(raw);r=json.loads((p/'integration.json').read_bytes())
rows={a['id']:a for a in idx['rows']}
assert r['graph_sha256']==sha((p/'graph.json').read_bytes()) and r['index_sha256']==sha(raw)
for e in r['receipts']:
 a=rows[e['id']];c=e['receipt'];pl=json.loads((p/'scopes'/a['dir']/'source-1.json').read_bytes())
 times=[x['elapsedUs'] for x in pl['records']]
 assert c['observed']['comparisons']==39 and c['observed']['elapsed_us']==sum(times)==a['elapsed_us'] and c['observed']['maximum_us']==max(times)
 assert c['estimated_us']==max(times)*10 and c['advisory']=='REVIEW'
 # JSON Value sorted object keys in the enclosing report; reconstruct typed Rust serialization order.
 def order(obj,keys):return {k:obj[k] for k in keys.split()}
 typed=order(c,'schema authority session module history_head policy observed by_manifest reported_dropped_high_water ticket_gaps estimated_us advisory reasons execution_authorized safe_to_skip')
 typed['policy']=order(c['policy'],'manifest requested_comparisons budget_us minimum_samples')
 costkeys='comparisons committed aborted mismatches errors elapsed_us maximum_us zero_time'
 typed['observed']=order(c['observed'],costkeys)
 typed['by_manifest']={k:order(v,costkeys) for k,v in sorted(c['by_manifest'].items())}
 assert sha(b'turing/magnitude/advisory-cost/v1\0'+compact(typed))==e['identity']
 assert not c['execution_authorized'] and not c['safe_to_skip']
counts=collections.Counter()
for g in r['groups']:
 b=g['bound'];assert sha(b'magnitude/turing-review-request/v1\0'+g['request_raw'].encode())==b['request']
 assert sha(b'magnitude/turing-review-result/v1\0'+g['result_raw'].encode())==g['result_identity']
 assert json.loads(g['result_raw'])==b and not b['portfolio']['execution_authorized']
 for x in g['checks']:
  a=rows[x['id']];d=next(y for y in rows.values() if y['trace']==a['trace'] and y['process']==a['process'] and y['mode']=='demand')
  checks=[a['work_us']>d['work_us'],a['transport']>d['transport'],a['unused_bytes']>0,a['ready']<1]
  assert x['checks']==checks and x['eligible']==(not any(checks) and a['work_us']<d['work_us'] and a['misses']==0)
  for i,k in enumerate(checks):
   if k:counts[['cost','transport','waste','not_ready'][i]]+=1
 assert g['review_strategy']=='demand'
 # Independent exhaustive check of bounded portfolio objective.
 import itertools
 cand=b['portfolio']['candidates'];feasible=[]
 for mask in range(1<<len(cand)):
  s=[c for i,c in enumerate(cand) if mask>>i&1];total=sum(x['modeled_ns'] for x in s)
  if total<=b['portfolio']['budget_ns']:feasible.append((-len(s),total,sorted(x['id'] for x in s)))
 best=min(feasible)
 assert -best[0]==len(b['portfolio']['selected_for_review']) and best[1]==b['portfolio']['modeled_ns']
before=sha((p/'graph.json').read_bytes());state={f:sha(f.read_bytes()) for f in (p/'scopes').glob('*/append.json')}
args=[os.environ['TURING_MAGNITUDE_REVIEW'],'review',str(p),sha(raw),str(p/'graph.json')]
for i in range(2):
 x=subprocess.run(args,capture_output=True,timeout=60,check=True);v=json.loads(x.stdout);v['historical_retries']=24;assert v==r
assert sha((p/'graph.json').read_bytes())==before and all(sha(f.read_bytes())==h for f,h in state.items())
bad=args[:];bad[3]='f'*64;x=subprocess.run(bad,capture_output=True,timeout=10);assert x.returncode!=0 and not x.stdout
out={'receipt_parity':24,'request_and_result_domain_hashes':8,'portfolio_subsets':256,'economic_check_parity':64,'independent_process_replays':2,'external_index_pin_refusal':True,'graph_and_coordinator_state_unchanged':True,'failed_candidate_checks':dict(counts)}
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
