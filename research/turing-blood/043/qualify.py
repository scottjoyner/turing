import json,pathlib,hashlib,collections,sys
P=pathlib.Path;w=P(sys.argv[1])
def load(p,pin):
 b=p.read_bytes();assert hashlib.sha256(b).hexdigest()==pin,p;return json.loads(b)
p=load(w/'prediction-5.json','1835aa191b760144728ca4f37792978498000c3cdf592f289a6def58dc3dd43d')
d=load(w/'feature-decisions.json','ba1e0105de490d63dbf8d7cc026b0ad19d92b7c5abfa5dfefd1ab6e3dd89a48b')
inv=load(w/'holdout-inventory.json','75e06b24bae6975f85a63ed7ccc375244c038c64fdaf4ae5ee711542d954694e')
assert len(inv)==16
a={}
for e in inv:
 r=load(w/'arms'/e['file'],e['sha256']);k=(e['session'],e['cap'],e['mode']);assert k not in a and r['scene']==5 and r['frames']==21 and r['executionAuthorized'] is False;a[k]=r
pred={(r['cap'],r['mode']):r for r in p['results']}
frames=0
for (s,c,m),r in a.items():
 v=pred[c,m]
 for k in ['catalog','source','frames','aggregate','floor','bytes','decodes','peakPartial','visible','correct']:assert r[k]==v[k],(s,c,m,k)
 for x,y in zip(v['samples'],r['samples']):
  for k in x:assert x[k]==y[k],(s,c,m,k,x[k],y[k])
  frames+=1
 assert v['partialUpper']>=r['peakPartial'] and r['rssBytes']<=d['rss_heuristic']
for c in [1,2,4,8]:
 for m in ['baseline','retained']:
  x,y=a[1,c,m],a[2,c,m];assert all(x[k]==y[k] for k in x if k not in ('rssBytes','elapsedMs'))
 for s in (1,2):
  x,y=a[s,c,'baseline'],a[s,c,'retained']
  for f,g in zip(x['samples'],y['samples']):
   assert all(f[k]==g[k] for k in ('camera','ids','visible','correct','bps','pixels','depth','faces','visits','clipped'))
  assert x['reads']-y['reads']==y['hits'] and y['bytes']<=x['bytes']
counts=collections.Counter()
def qualify(decisions):
 out=collections.Counter()
 for q in decisions:
  if q['review'] is None:out['hold']+=1;continue
  c,m=q['review'];lim=q['limits'];ok=True
  for s in (1,2):
   r=a[s,c,m];v=[r[k] for k in ('aggregate','floor','bytes','decodes','peakPartial','rssBytes')]
   ok&=all(x>=y if i<2 else x<=y for i,(x,y) in enumerate(zip(v,lim)))
  out['pass' if ok else 'fail']+=1
 return dict(out)
new=qualify(d['decisions']);old=qualify(load(w/'frozen-k.json','d256b1c1cb7c58e3b479255fddea4d396f6cf23663dc0fb94c5d7fb80e5aa1e6')['decisions'])
assert sum(new.values())==sum(old.values())==648
s=dict(schema='turing.feature-holdout-qualification.v1',predicted_arms=16,exact_frame_predictions=frames,mode_frame_parity=168,session_pairs=8,old_policy=old,new_policy=new,counts=d['counts'],rss_observed_max=max(r['rssBytes'] for r in a.values()),rss_heuristic=d['rss_heuristic'],prediction_pin=d['prediction_sha256'],admission='HOLD',execution_authorized=False)
print(json.dumps(s,indent=2,sort_keys=True))
