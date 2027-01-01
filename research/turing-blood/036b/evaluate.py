import json,hashlib,itertools,collections,pathlib
p=pathlib.Path.cwd(); worlds=['032B','033','033A','034-TWO-DEPTH']
sha=lambda b:hashlib.sha256(b).hexdigest()
load=lambda f:json.loads(f.read_bytes())
axes=((50000,150000,250000),(16,64),(350000,500000),(64*1048576,80*1048576),(9000,7000,4000),(10000,9000,7000))
keys=set(itertools.product([1,2,4,8],*axes))
arms=list(itertools.product(['xy','xz'],['baseline','decoded']))
def vec(r):return (r['transport'],r['decodes'],r['partial'],r['rss'],10000-r['quality'],10000-r['floor'])
def envelope(rows):return tuple(map(max,zip(*map(vec,rows))))
def fails(v,l):return [i for i,(a,b) in enumerate(zip(v,l)) if a>b]
def rank(v,a):return (*v[:5],*a)
def pick(items):return ':'.join(min(items)[-2:]) if items else 'hold'
world={};pins={};catalogs=set();sourcechecks=0
for n in worlds:
 d=p/'inputs'/n; raw=(d/'policy-input.json').read_bytes(); x=json.loads(raw); r=load(d/'policy-result.json')
 assert x['schema']=='turing.quality-policy.v1' and x['execution_authorized'] is False and x['source_authenticated'] is False
 assert r['input_sha256']==sha(raw) and r['admission']=='HOLD' and r['execution_authorized'] is False and r['source_authenticated'] is False
 assert x['coverage_sha256']==sha((d/'layout-first.json').read_bytes())
 cov=load(d/'layout-first.json')['coverage']; grouped=collections.defaultdict(list); inventory=set()
 for row in x['rows']:
  a=(row['layout'],row['mode']);k=(row['policy'],*a,row['session']);assert k not in inventory;inventory.add(k)
  q=[v for v in cov if v['name']==a[0] and v['n']==row['policy']]
  assert q and all(v['visible']>0 for v in q)
  assert row['quality']==sum(v['depthMatches'] for v in q)*10000//sum(v['visible'] for v in q)
  assert row['floor']==min(v['depthMatches']*10000//v['visible'] for v in q)
  grouped[(row['policy'],*a)].append(row);sourcechecks+=1
 assert inventory==set(itertools.product([1,2,4,8],['xy','xz'],['baseline','decoded'],[1,2]))
 cat={a['catalog'] for a in x['rows']};assert len(cat)==2 and not cat&catalogs;catalogs|=cat
 env={k:envelope(v) for k,v in grouped.items()}; decisions={}; counts=collections.Counter()
 for z in r['decisions']:
  k=(z['policy'],*z['limits']);assert k in keys and k not in decisions and z['execution_authorized'] is False
  lim=k[1:];checks={(c['layout'],c['mode']):c for c in z['checks']};assert len(z['checks'])==4 and set(checks)==set(arms)
  e=[]
  for a in arms:
   v=env[(k[0],*a)];f=fails(v,lim)
   assert checks[a]['failed']==f and checks[a]['rss_max']==v[3]
   if not f:e.append(rank(v,a))
  assert z['review']==pick(e);counts[z['review']]+=1;decisions[k]=z['review']
 assert set(decisions)==keys and dict(counts)==r['counts'] and r['comparisons']==41472
 world[n]=(env,decisions);pins[n]=sha(raw)
robust={k:tuple(map(max,zip(*(world[n][0][k] for n in worlds)))) for k in world[worlds[0]][0]}
cases=[];counts=collections.Counter();relaxed=0;any_world=0;all_world=0;different=0;intersection=0
lines=['namespace app','pub fn main() {}']
for i,k in enumerate(sorted(keys)):
 policy,*lim=k;eligible=[];rel=[];checks=[]
 lines.append(f'test "robust {i:04d}" {{')
 for a in arms:
  v=robust[(policy,*a)];f=fails(v,lim)
  union=sorted({j for n in worlds for j in fails(world[n][0][(policy,*a)],lim)})
  assert union==f;intersection+=1
  if not f:eligible.append(rank(v,a))
  if all(j==5 for j in f):rel.append(rank(v,a))
  mask=sum(1<<j for j in f)
  lines.append(' assert shared.violations('+','.join(map(str,(*v,*lim)))+') == '+str(mask))
  checks.append(dict(layout=a[0],mode=a[1],values=v,failed=f))
 lines.append('}')
 winner=pick(eligible);counts[winner]+=1
 w=[world[n][1][k] for n in worlds]
 any_world+=any(v!='hold' for v in w);all_world+=all(v!='hold' for v in w);different+=len(set(w))>1
 relaxed+=winner=='hold' and bool(rel)
 cases.append(dict(policy=policy,limits=lim,review=winner,world_reviews=w,checks=checks,execution_authorized=False))
# Explicit equality and just-above controls are not observations.
for j in range(6):
 lim=[10]*6; v=lim.copy()
 lines.append(f'test "boundary {j} equality" {{ assert shared.violations('+','.join(map(str,(*v,*lim)))+') == 0 }')
 v[j]+=1
 lines.append(f'test "boundary {j} exceeded" {{ assert shared.violations('+','.join(map(str,(*v,*lim)))+') == '+str(1<<j)+' }')
(p/'project/app/main.blood').write_text('\n'.join(lines)+'\n')
(p/'evidence/robust-results.json').write_text(json.dumps(dict(schema='turing.robust-historical-review.v1',source_pins=pins,decisions=cases,execution_authorized=False,source_authenticated=False,admission='HOLD'),indent=2))
summary=dict(status='PASS',worlds=len(worlds),source_rows=sourcechecks,unique_catalogs=len(catalogs),prior_native_decisions=len(keys)*len(worlds),prior_native_candidate_checks=len(keys)*len(worlds)*4,robust_decisions=len(keys),robust_candidate_checks=intersection,counts=dict(counts),any_world_nonhold=any_world,all_world_nonhold=all_world,world_review_disagreement=different,aggregate_only_prevented=relaxed,execution_authorized=False,admission='HOLD')
(p/'evidence/summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
