"""Evaluate frozen policy, never choose a replacement using holdout data."""
import collections,hashlib,itertools,json,pathlib,sys
P=pathlib.Path
def need(ok,msg):
 if not ok:raise ValueError(msg)
def load(p,pin,cap):
 b=p.read_bytes();need(len(b)<=cap and hashlib.sha256(b).hexdigest()==pin,'input pin');return json.loads(b)
def main(root,inventory_pin):
 frozen=load(root/'review.json','d256b1c1cb7c58e3b479255fddea4d396f6cf23663dc0fb94c5d7fb80e5aa1e6',524288)
 inv=load(root/'holdout-inventory.json',inventory_pin,16384)
 need(len(inv)==16 and len(frozen['decisions'])==648 and frozen['execution_authorized'] is False,'inventory or scope')
 arms={}
 for e in inv:
  s,c,m=e['session'],e['cap'],e['mode'];k=(s,c,m)
  need(s in (1,2) and c in (1,2,4,8) and m in ('baseline','retained') and e['scene']==4 and k not in arms,'arm identity')
  name=f's{s}-w4-r{c}-{m}.json';need(e['file']==name,'file identity')
  p=root/'arms'/name;need(p.stat().st_size==e['bytes'],'arm size')
  r=load(p,e['sha256'],65536)
  need(r['scene']==4 and r['cap']==c and r['mode']==m and r['scope']=='synthetic-holdout-raw-in-memory' and r['sourceAuthenticated'] is False and r['executionAuthorized'] is False,'scope')
  q=r['samples'];need(len(q)==r['frames']==24,'frame count')
  for x in q:
   need(0<=x['correct']<=x['visible']<=16384 and x['visible']>0 and x['bps']==10000*x['correct']//x['visible'],'quality arithmetic')
   need(x['frameBytes']==262144 and x['partial']==x['staging']+x['frameBytes'] and 0<=x['staging']<=x['stagingUpperBound']<=6000000,'memory arithmetic')
   need(all(len(x[k])==64 and set(x[k])<=set('0123456789abcdef') for k in ('pixels','depth','faces')),'hash')
   need(0<=x['cache']<=(150000 if m=='retained' else 0),'cache')
  v=sum(x['visible'] for x in q);co=sum(x['correct'] for x in q)
  need((r['visible'],r['correct'],r['aggregate'],r['floor'])==(v,co,10000*co//v,min(x['bps'] for x in q)),'quality totals')
  need(r['reads']==r['decodes']==sum(x['reads'] for x in q) and r['bytes']==sum(x['transport'] for x in q) and r['hits']==sum(x['cacheHits'] for x in q) and r['newDecodedBytes']==sum(x['newDecodedBytes'] for x in q),'resource totals')
  need(r['peakPartial']==max(x['partial'] for x in q) and r['peakCache']==max(x['cache'] for x in q) and r['peakStaging']==max(x['stagingUpperBound'] for x in q) and 0<r['rssBytes']<=1000000000,'resource maxima')
  arms[k]=r
 need(len({r['catalog'] for r in arms.values()})==1,'world catalog')
 for c,m in itertools.product((1,2,4,8),('baseline','retained')):
  a,b=arms[1,c,m],arms[2,c,m]
  need(all(a[k]==b[k] for k in a if k not in ('rssBytes','elapsedMs')),'session parity')
 for s,c in itertools.product((1,2),(1,2,4,8)):
  a,b=arms[s,c,'baseline'],arms[s,c,'retained']
  need(all(all(x[k]==y[k] for k in ('camera','ids','visible','correct','bps','pixels','depth','faces','visits','clipped')) for x,y in zip(a['samples'],b['samples'])),'mode frame parity')
  need(a['reads']-b['reads']==b['hits'] and b['bytes']<=a['bytes'],'retention counters')
 env={}
 for c,m in itertools.product((1,2,4,8),('baseline','retained')):
  a,b=arms[1,c,m],arms[2,c,m]
  env[c,m]=[min(a['aggregate'],b['aggregate']),min(a['floor'],b['floor']),max(a['bytes'],b['bytes']),max(a['decodes'],b['decodes']),max(a['peakPartial'],b['peakPartial']),max(a['rssBytes'],b['rssBytes'])]
 names=('aggregate','floor','bytes','decodes','partial','rss')
 counts=collections.Counter();violations=collections.Counter();bycap=collections.defaultdict(collections.Counter);decisions=[]
 for d in frozen['decisions']:
  need(d['execution_authorized'] is False,'frozen scope')
  pick=d['review'];lim=d['limits'];need(len(lim)==6,'limits')
  if pick is None:counts['frozen_hold']+=1;fail=[]
  else:
   a=env[tuple(pick)]
   fail=[names[i] for i in range(6) if (a[i]<lim[i] if i<2 else a[i]>lim[i])]
   counts['selected']+=1;out='failed' if fail else 'passed';counts[out]+=1;bycap[str(pick[0])][out]+=1;violations.update(fail)
  decisions.append(dict(limits=lim,frozen_review=pick,violations=fail,execution_authorized=False))
 return dict(schema='turing.frozen-holdout-review.v1',inventory_sha256=inventory_pin,frozen_review_sha256='d256b1c1cb7c58e3b479255fddea4d396f6cf23663dc0fb94c5d7fb80e5aa1e6',arms=16,frames=384,session_pairs=8,mode_frame_parity=192,envelopes=[dict(cap=c,mode=m,values=v) for (c,m),v in env.items()],counts=dict(counts),violations=dict(violations),bycap={k:dict(v) for k,v in bycap.items()},decisions=decisions,source_authenticated=False,execution_authorized=False,admission='HOLD')
if __name__=='__main__':print(json.dumps(main(P(sys.argv[1]),sys.argv[2]),sort_keys=True,separators=(',',':')))
