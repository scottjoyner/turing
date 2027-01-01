import pathlib,json,hashlib,collections,itertools,subprocess,copy
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest()
raw=(p/'policy-input.json').read_bytes();x=json.loads(raw);worlds=[s['world'] for s in x['sources']]
prior={}
for s in x['sources']:
 d=p/'inputs'/s['world'];a=(d/'policy-input.json').read_bytes();b=(d/'policy-result.json').read_bytes()
 assert sha(a)==s['input_sha256'] and sha(b)==s['result_sha256']
 assert json.loads(a)['rows']==[{k:v for k,v in r.items() if k!='world'} for r in x['rows'] if r['world']==s['world']]
 prior[s['world']]={(r['policy'],*r['limits']):r for r in json.loads(b)['decisions']}
r=json.load(open('policy-result.json'));assert r['input_sha256']==sha(raw) and not r['execution_authorized'] and not r['source_authenticated']
counts=collections.Counter();by=collections.defaultdict(collections.Counter);seen=set();all_adaptive=0;any_adaptive=0;floor_reject=0;worldchecks=0
for d in r['decisions']:
 limits=d['limits'];n=d['policy'];key=(n,*limits);assert key not in seen;seen.add(key)
 groups=collections.defaultdict(list)
 for a in x['rows']:
  if a['policy']==n:groups[a['layout'],a['mode']].append(a)
 valid=[];relaxed=[];checks={};world_eligible={w:False for w in worlds}
 for (l,m),arms in groups.items():
  assert len(arms)==8
  def vals(a):return [a['transport'],a['decodes'],a['partial'],a['rss'],10000-a['quality'],10000-a['floor']]
  worst=[max(vals(a)[i] for a in arms) for i in range(6)]
  f=[i for i,(v,c) in enumerate(zip(worst,limits)) if v>c];per={}
  for w in worlds:
   ww=[a for a in arms if a['world']==w];assert len(ww)==2
   wf=[i for i,c in enumerate(limits) if max(vals(a)[i] for a in ww)>c]
   prev=next(c for c in prior[w][key]['checks'] if (c['layout'],c['mode'])==(l,m))
   assert wf==prev['failed'];worldchecks+=1;per[w]=wf
   if not wf:world_eligible[w]=True
  rank=(*worst[:5],l,m)
  if not f:valid.append(rank)
  if all(i==5 for i in f):relaxed.append(rank)
  checks[l,m]=(f,per,worst)
 expected='hold' if not valid else ':'.join(min(valid)[-2:])
 assert d['review']==expected and len(d['checks'])==4 and not d['execution_authorized']
 for c in d['checks']:assert checks[c['layout'],c['mode']]==(c['failed'],c['world_failures'],c['worst'])
 counts[expected]+=1;by[str(n)][expected]+=1
 all_adaptive+=all(world_eligible.values());any_adaptive+=any(world_eligible.values())
 floor_reject+=not valid and bool(relaxed)
assert len(seen)==864 and worldchecks==13824 and r['comparisons']==20736 and r['cache_hits']==1728 and dict(counts)==r['counts']
assert seen==set(itertools.product([1,2,4,8],[50000,150000,250000],[16,64],[350000,500000],[64*1048576,80*1048576],[9000,7000,4000],[10000,9000,7000]))
binary=str(p/'target/debug/examples/turing_cross_world_quality')
z=subprocess.run([binary,'policy-input.json',sha(raw)],capture_output=True,check=True,timeout=120);assert json.loads(z.stdout)==r
controls=[]
def reject(name,f,pin):
 z=subprocess.run([binary,str(f),pin],capture_output=True,timeout=10);assert z.returncode!=0 and not z.stdout;controls.append(name)
reject('wrong pin','policy-input.json','0'*64)
for name,edit in [('duplicate arm',lambda a:a['rows'].__setitem__(1,copy.deepcopy(a['rows'][0]))),('missing world arm',lambda a:a['rows'].pop()),('authority escalation',lambda a:a.update(execution_authorized=True)),('invalid floor',lambda a:a['rows'][0].update(floor=10001)),('duplicate world source',lambda a:a['sources'].__setitem__(1,copy.deepcopy(a['sources'][0]))),('mixed catalog',lambda a:a['rows'][0].update(catalog='f'*64))]:
 a=copy.deepcopy(x);edit(a);f=p/f'negative-{len(controls)}.json';f.write_text(json.dumps(a));reject(name,f,sha(f.read_bytes()))
out=dict(status='PASS',decisions=len(seen),world_checks=worldchecks,candidate_checks=4*len(seen),counts=dict(counts),by_policy=by,all_world_adaptive_feasible=all_adaptive,any_world_feasible=any_adaptive,aggregate_only_admissions_prevented=floor_reject,replays=1,controls=controls)
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
