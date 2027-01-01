import collections,hashlib,itertools,json,pathlib,subprocess,copy
p=pathlib.Path.cwd();raw=(p/'policy-input.json').read_bytes();sha=lambda b:hashlib.sha256(b).hexdigest()
data=json.loads(raw);result=json.loads((p/'policy-result.json').read_bytes());assert result['input_sha256']==sha(raw)
assert not result['execution_authorized'] and not result['source_authenticated']
rows=data['rows'];corpus=max(r['rss'] for r in rows);counts=collections.Counter();fallback=collections.Counter();by_policy=collections.defaultdict(collections.Counter);changed=[]
keys=set()
for v in result['decisions']:
 policy=v['policy'];limits=v['limits'];key=(policy,*limits);assert key not in keys;keys.add(key)
 groups=collections.defaultdict(list)
 for r in rows:
  if r['policy']==policy:groups[r['mode'],r['budget']].append(r)
 feasible=[];old=[];expected={}
 for (mode,budget),a in groups.items():
  assert len(a)==2
  maxima=[max(x[k] for x in a) for k in ['transport','decodes','partial','budget','rss']]
  failed=[i for i,(x,y) in enumerate(zip(maxima,limits)) if x>y]
  expected[mode,budget]=(failed,maxima[-1])
  rank=(*maxima[:3],budget,mode)
  if not failed:
   feasible.append(rank)
   if corpus<=limits[-1]:old.append(rank)
 def choose(a):
  if not a:return 'hold'
  x=min(a);return f'{x[-1]}:{x[-2]}'
 selected=choose(feasible);prior=choose(old)
 assert selected==v['review'] and prior==v['corpus_envelope_review'] and not v['execution_authorized']
 assert len(v['checks'])==5
 for c in v['checks']:
  assert expected[c['mode'],c['budget']]==(c['failed'],c['rss_max'])
 counts[selected]+=1;fallback[prior]+=1;by_policy[str(policy)][selected]+=1
 if selected!=prior:changed.append(key);assert prior=='hold'
assert len(keys)==1152 and dict(counts)==result['counts']
assert fallback=={'hold':933,'baseline:0':77,'decoded:15000':82,'decoded:150000':60}
assert len(changed)==81 and result['comparisons']==57600 and result['cache_hits']==2304
bin=str(p/'target/debug/examples/turing_memory_policy');args=[bin,'policy-input.json',sha(raw)]
for _ in range(2):
 r=subprocess.run(args,capture_output=True,timeout=90,check=True);assert json.loads(r.stdout)==result
controls=[]
def reject(name,args):
 r=subprocess.run(args,capture_output=True,timeout=15);assert r.returncode!=0 and not r.stdout
 controls.append({'name':name,'error':r.stderr.decode().strip()})
reject('wrong input pin',[bin,'policy-input.json','f'*64])
for name,edit in [('duplicate arm',lambda x:x['rows'].__setitem__(1,copy.deepcopy(x['rows'][0]))),('missing arm',lambda x:x['rows'].pop()),('zero RSS',lambda x:x['rows'][0].update(rss=0)),('mismatched deterministic counter',lambda x:x['rows'][0].update(transport=1)),('authority escalation',lambda x:x.update(execution_authorized=True)),('invalid batch identity',lambda x:x['rows'][0].update(batch='bad'))]:
 v=copy.deepcopy(data);edit(v);f=p/f'negative-{len(controls)}.json';f.write_text(json.dumps(v));reject(name,[bin,str(f),sha(f.read_bytes())])
out={'status':'PASS','decisions':1152,'candidate_checks':5760,'per_session_constraint_comparisons':57600,'reference_030_corpus_fallback_counts':dict(fallback),'counts':dict(counts),'additional_reviews':len(changed),'by_policy':by_policy,'replays':2,'controls':controls,'execution_authorized':False}
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps(out))
