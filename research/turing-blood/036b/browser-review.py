import json,pathlib
p=pathlib.Path.cwd()
n=json.loads((p/'inputs/034-TWO-DEPTH/policy-input.json').read_bytes())['rows']
summary=[]
for a in (0,32):
 x=json.loads((p/'inputs/browser'/f'browser-result-{a}.json').read_bytes());assert x['status']=='PASS' and x['pressureMiB']==a
 seen=set()
 for r in x['results']:
  k=(r['layout'],r['cap'],r['mode']);assert k not in seen;seen.add(k)
  rows=[v for v in n if (v['layout'],v['policy'],v['mode'])==k]
  assert len(rows)==2 and all(r['transport']==v['transport'] and r['peakPartial']==v['partial'] for v in rows)
 assert len(seen)==16
 summary.append(dict(pressureMiB=a,matched_configurations=len(seen),sampled_process_tree_rss=x['process_tree_rss_sampled_peak'],scope=x['rss_scope']))
out=dict(status='PASS',browser_configurations=32,matched_node_sessions=64,profiles=summary,execution_authorized=False,prospective_bound=False)
(p/'evidence/browser-review.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
