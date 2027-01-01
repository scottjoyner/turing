import collections,hashlib,itertools,json,pathlib
p=pathlib.Path.cwd(); load=lambda f:json.loads(f.read_bytes()); sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
i=load(p/'inputs/policy-input.json');n=load(p/'inputs/policy-result.json');b=load(p/'inputs/robust-results.json');blood=load(p/'inputs/blood-final.json')
assert n['input_sha256']==sha(p/'inputs/policy-input.json')
for a in (i,n,b):
 assert a['execution_authorized'] is False and a['source_authenticated'] is False
assert n['admission']==b['admission']=='HOLD' and blood['passed']==876 and blood['failed']==0
worlds=['032B','033','033A','034-TWO-DEPTH']; arms=list(itertools.product(['xy','xz'],['baseline','decoded']))
assert {s['world']:s['input_sha256'] for s in i['sources']}==b['source_pins']
assert len(i['rows'])==128
def key(d):return (d['policy'],*d['limits'])
grid=set(itertools.product([1,2,4,8],[50000,150000,250000],[16,64],[350000,500000],[64*1048576,80*1048576],[9000,7000,4000],[10000,9000,7000]))
nd={key(d):d for d in n['decisions']};bd={key(d):d for d in b['decisions']}
assert set(nd)==set(bd)==grid and len(n['decisions'])==len(b['decisions'])==864
def vec(a):return (a['transport'],a['decodes'],a['partial'],a['rss'],10000-a['quality'],10000-a['floor'])
groups=collections.defaultdict(list)
for r in i['rows']:groups[(r['world'],r['policy'],r['layout'],r['mode'])].append(r)
assert set(groups)==set(itertools.product(worlds,[1,2,4,8],['xy','xz'],['baseline','decoded']))
env={};catalog={}
for k,g in groups.items():
 assert len(g)==2 and {r['session'] for r in g}=={1,2} and len({r['catalog'] for r in g})==1
 env[k]=tuple(map(max,zip(*map(vec,g))));catalog[k]=g[0]['catalog']
def fail(v,lim):return [j for j,(x,y) in enumerate(zip(v,lim)) if x>y]
counts=collections.Counter();adaptive=[]; allfeasible=0; worldmatches=0; candidate=0; components=0
for k in sorted(grid):
 a,c=nd[k],bd[k];assert a['review']==c['review'] and a['execution_authorized'] is c['execution_authorized'] is False
 ac={(x['layout'],x['mode']):x for x in a['checks']};cc={(x['layout'],x['mode']):x for x in c['checks']}
 assert len(a['checks'])==len(c['checks'])==4 and set(ac)==set(cc)==set(arms)
 decisions=[];lim=k[1:]; policy=k[0]
 for arm in arms:
  x,y=ac[arm],cc[arm]
  assert x['worst']==y['values'] and x['failed']==y['failed'];components+=6;candidate+=1
  for w in worlds:
   assert x['world_failures'][w]==fail(env[(w,policy,*arm)],lim);worldmatches+=1
 for wi,w in enumerate(worlds):
  available=[]
  for arm in arms:
   v=env[(w,policy,*arm)]
   if not fail(v,lim):available.append((*v[:5],*arm))
  winner=min(available) if available else None
  choice=':'.join(winner[-2:]) if winner else 'hold'
  assert choice==c['world_reviews'][wi]
  decisions.append(dict(world=w,review=choice,catalog=catalog[(w,policy,*winner[-2:])] if winner else None,values=list(env[(w,policy,*winner[-2:])]) if winner else None))
 all_ok=all(x['review']!='hold' for x in decisions);allfeasible+=all_ok
 if all_ok and a['review']=='hold':adaptive.append(dict(policy=policy,limits=lim,world_bound_reviews=decisions,execution_authorized=False))
 counts[a['review']]+=1
assert dict(counts)==n['counts'] and allfeasible==80 and len(adaptive)==8
out=dict(status='PASS',fixed_decisions=len(grid),candidate_parity=candidate,component_parity=components,world_failure_vectors=worldmatches,world_review_parity=len(grid)*4,fixed_counts=dict(counts),adaptive_all_world=allfeasible,adaptive_only=len(adaptive),input_sha256=sha(p/'inputs/policy-input.json'),native_sha256=sha(p/'inputs/policy-result.json'),blood_reference_sha256=sha(p/'inputs/robust-results.json'),execution_authorized=False,source_authenticated=False,admission='HOLD')
(p/'evidence/parity-summary.json').write_text(json.dumps(out,indent=2)+'\n')
(p/'evidence/adaptive-only.json').write_text(json.dumps(dict(schema='turing.adaptive-historical-review.v1',source_pins=b['source_pins'],decisions=adaptive,execution_authorized=False,source_authenticated=False,admission='HOLD'),indent=2)+'\n')
print(json.dumps(out))
