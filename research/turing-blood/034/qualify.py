import pathlib,json,hashlib,subprocess,collections,copy,itertools
p=pathlib.Path.cwd();raw=(p/'policy-input.json').read_bytes();sha=lambda b:hashlib.sha256(b).hexdigest();x=json.loads(raw);r=json.loads((p/'policy-result.json').read_bytes())
assert r['input_sha256']==sha(raw) and not r['execution_authorized'] and not r['source_authenticated']
counts=collections.Counter();by=collections.defaultdict(collections.Counter);seen=set();aggregate_only=0
for d in r['decisions']:
 limits=d['limits'];policy=d['policy'];k=(policy,*limits);assert k not in seen;seen.add(k)
 groups=collections.defaultdict(list)
 for a in x['rows']:
  if a['policy']==policy:groups[a['layout'],a['mode']].append(a)
 feasible=[];relaxed=[];checks={}
 for (l,m),arms in groups.items():
  assert len(arms)==2
  vals=[max(a[f] for a in arms) for f in ['transport','decodes','partial','rss']]+[10000-min(a[f] for a in arms) for f in ['quality','floor']]
  failed=[i for i,(v,c) in enumerate(zip(vals,limits)) if v>c]
  rank=(*vals[:5],l,m)
  if not failed:feasible.append(rank)
  if all(i==5 for i in failed):relaxed.append(rank)
  checks[l,m]=(failed,vals[3])
 expected='hold' if not feasible else ':'.join(min(feasible)[-2:])
 assert d['review']==expected and not d['execution_authorized']
 assert len(d['checks'])==4
 for c in d['checks']:assert checks[c['layout'],c['mode']]==(c['failed'],c['rss_max'])
 counts[expected]+=1;by[str(policy)][expected]+=1
 if not feasible and relaxed:aggregate_only+=1
expected_keys=set(itertools.product([1,2,4,8],[50000,150000,250000],[16,64],[350000,500000],[64*1048576,80*1048576],[9000,7000,4000],[10000,9000,7000]))
assert seen==expected_keys and len(seen)==864 and r['comparisons']==41472 and r['cache_hits']==1728 and dict(counts)==r['counts']
binary=str(p/'target/debug/examples/turing_quality_policy');args=[binary,'policy-input.json',sha(raw)]
for _ in range(1):
 z=subprocess.run(args,capture_output=True,check=True,timeout=120);assert json.loads(z.stdout)==r
controls=[]
def reject(name,args):
 z=subprocess.run(args,capture_output=True,timeout=10);assert z.returncode!=0 and not z.stdout;controls.append(name)
reject('wrong pin',[binary,'policy-input.json','0'*64])
for name,edit in [('duplicate',lambda x:x['rows'].__setitem__(1,copy.deepcopy(x['rows'][0]))),('authority',lambda x:x.update(execution_authorized=True)),('invalid floor',lambda x:x['rows'][0].update(floor=10001)),('missing row',lambda x:x['rows'].pop()),('mismatched coverage',lambda x:x['rows'][0].update(quality=9999))]:
 y=copy.deepcopy(x);edit(y);f=p/f'negative-{len(controls)}.json';f.write_text(json.dumps(y));reject(name,[binary,str(f),sha(f.read_bytes())])
out=dict(status='PASS',decisions=len(seen),candidate_checks=4*len(seen),counts=dict(counts),by_policy=by,aggregate_only_admissions_prevented=aggregate_only,replays=1,controls=controls)
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
