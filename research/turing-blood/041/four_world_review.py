"""Four-world/two-session six-constraint historical Node advisory review."""
import collections,hashlib,itertools,json,pathlib,sys
P=pathlib.Path
def need(ok,msg):
 if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def load(root,expected):
 raw=(root/'inventory.json').read_bytes();need(len(raw)<=32768 and sha(raw)==expected,'inventory external pin');inv=json.loads(raw);need(len(inv)==64,'inventory')
 arms={};det=('catalog','source','frames','aggregate','floor','visible','correct','reads','bytes','decodes','newDecodedBytes','peakPartial','peakStaging','peakCache','hits','samples')
 for e in inv:
  s,w,c,m=(e[k] for k in ('session','scene','cap','mode'))
  key=(s,w,c,m);need(key not in arms and s in (1,2) and w in (0,1,2,3) and c in (1,2,4,8) and m in ('baseline','retained'),'arm identity')
  name=f's{s}-w{w}-r{c}-{m}.json';need(e['file']==name,'file identity')
  b=(root/'arms'/name).read_bytes();need(len(b)==e['bytes']<=65536 and sha(b)==e['sha256'],'arm pin')
  r=json.loads(b);need(r['schema']=='turing.measured-node-arm.v1' and (r['scene'],r['cap'],r['mode'])==(w,c,m) and r['scope']==('synthetic-oriented-raw-in-memory' if w<2 else 'synthetic-front-raw-in-memory') and r['executionAuthorized'] is False and r['sourceAuthenticated'] is False,'scope')
  q=r['samples'];need(len(q)==r['frames']==(19 if w<2 else 18),'frames')
  for x in q:
   need(0<=x['correct']<=x['visible']<=16384 and x['visible']>0 and x['bps']==10000*x['correct']//x['visible'],'frame quality')
   need(x['frameBytes']==262144 and x['partial']==x['staging']+x['frameBytes'] and 0<=x['staging']<=x['stagingUpperBound']<=6000000,'partial accounting')
   need(0<=x['cache']<=(150000 if m=='retained' else 0),'cache')
   need(all(len(x[k])==64 and set(x[k])<=set('0123456789abcdef') for k in ('pixels','depth','faces')),'frame hash')
  v=sum(x['visible'] for x in q);cor=sum(x['correct'] for x in q)
  need((r['visible'],r['correct'],r['aggregate'],r['floor'])==(v,cor,10000*cor//v,min(x['bps'] for x in q)),'quality totals')
  need(r['decodes']==r['reads']==sum(x['reads'] for x in q) and r['bytes']==sum(x['transport'] for x in q) and r['newDecodedBytes']==sum(x['newDecodedBytes'] for x in q) and r['hits']==sum(x['cacheHits'] for x in q),'resource totals')
  need(r['peakPartial']==max(x['partial'] for x in q) and r['peakStaging']==max(x['stagingUpperBound'] for x in q) and r['peakCache']==max(x['cache'] for x in q),'resource maxima')
  need(type(r['rssBytes']) is int and 0<r['rssBytes']<=1000000000,'rss')
  arms[key]=r
 frame_keys=('camera','ids','visible','correct','bps','pixels','depth','faces','visits','clipped')
 for w,c,m in itertools.product((0,1,2,3),(1,2,4,8),('baseline','retained')):
  a,b=arms[1,w,c,m],arms[2,w,c,m]
  need(all(a[k]==b[k] for k in det),'session deterministic mismatch')
 for s,w,c in itertools.product((1,2),(0,1,2,3),(1,2,4,8)):
  a,b=arms[s,w,c,'baseline'],arms[s,w,c,'retained']
  need(a['catalog']==b['catalog'] and a['source']==b['source'],'world identity')
  need(all(all(x[k]==y[k] for k in frame_keys) for x,y in zip(a['samples'],b['samples'])),'mode frame parity')
  need(a['reads']-b['reads']==b['hits'] and b['bytes']<=a['bytes'],'retention counters')
 return arms,sha(raw)
def main(root,expected):
 arms,pin=load(root,expected)
 env=[]
 for c,m in itertools.product((1,2,4,8),('baseline','retained')):
  rows=[arms[s,w,c,m] for s,w in itertools.product((1,2),(0,1,2,3))]
  env.append(dict(cap=c,mode=m,aggregate=min(r['aggregate'] for r in rows),floor=min(r['floor'] for r in rows),bytes=max(r['bytes'] for r in rows),decodes=max(r['decodes'] for r in rows),partial=max(r['peakPartial'] for r in rows),rss=max(r['rssBytes'] for r in rows)))
 limits=list(itertools.product((3000,6000,9000),(0,3000,6000,9000),(4000,8000,14000),(2,4,8),(270000,290000,320000),(64*1048576,80*1048576)))
 def good(x,l,relax=False):
  a,f,b,d,p,r=l
  return x['aggregate']>=a and (relax or x['floor']>=f) and x['bytes']<=b and x['decodes']<=d and x['partial']<=p and x['rss']<=r
 def rank(x):return (x['bytes'],x['decodes'],x['partial'],x['rss'],-x['floor'],-x['aggregate'],x['cap'],x['mode'])
 def envelopes_without(omit):
  v=[]
  for c,m in itertools.product((1,2,4,8),('baseline','retained')):
   rr=[arms[s,w,c,m] for s,w in itertools.product((1,2),(0,1,2,3)) if w!=omit]
   v.append(dict(cap=c,mode=m,aggregate=min(r['aggregate'] for r in rr),floor=min(r['floor'] for r in rr),bytes=max(r['bytes'] for r in rr),decodes=max(r['decodes'] for r in rr),partial=max(r['peakPartial'] for r in rr),rss=max(r['rssBytes'] for r in rr)))
  return v
 train={w:envelopes_without(w) for w in range(4)}
 counts=collections.Counter();decisions=[];checks=0;floor_holds=0
 folds=collections.Counter()
 for l in limits:
  eligible=[]
  for e in env:
   c,m=e['cap'],e['mode'];direct=True
   for s,w in itertools.product((1,2),(0,1,2,3)):
    x=arms[s,w,c,m];a,f,b,d,p,r=l
    direct &= x['aggregate']>=a and x['floor']>=f and x['bytes']<=b and x['decodes']<=d and x['peakPartial']<=p and x['rssBytes']<=r
    checks+=1
   need(direct==good(e,l),'direct/envelope parity')
   if direct:eligible.append(e)
  chosen=min(eligible,key=rank,default=None)
  counts['HOLD' if chosen is None else str(chosen['cap'])+':'+chosen['mode']]+=1
  floor_holds+=chosen is None and any(good(e,l,True) for e in env)
  fold_results=[]
  for w,ee in train.items():
   pick=min((e for e in ee if good(e,l)),key=rank,default=None)
   if pick is None:folds['hold']+=1;ok=None
   else:
    folds['selected']+=1
    a,f,b,d,p,r=l
    rr=[arms[ss,w,pick['cap'],pick['mode']] for ss in (1,2)]
    ok=all(x['aggregate']>=a and x['floor']>=f and x['bytes']<=b and x['decodes']<=d and x['peakPartial']<=p and x['rssBytes']<=r for x in rr)
    folds['passed' if ok else 'failed']+=1
   fold_results.append(dict(world=w,review=None if pick is None else [pick['cap'],pick['mode']],passes=ok))
  decisions.append(dict(limits=list(l),review=None if chosen is None else [chosen['cap'],chosen['mode']],folds=fold_results,execution_authorized=False))
 return dict(schema='turing.measured-six-constraint-review.v1',scope='four-synthetic-worlds-two-Node-sessions-mixed-epochs',inventory_sha256=pin,arms=len(arms),frames=sum(r['frames'] for r in arms.values()),session_pairs=32,mode_frame_parity=592,envelopes=env,scenarios=len(limits),direct_arm_checks=checks,counts=dict(counts),additional_floor_holds=floor_holds,leave_one_world_out=dict(folds),decisions=decisions,source_authenticated=False,execution_authorized=False,admission='HOLD')
if __name__=='__main__':
 need(len(sys.argv)==3,'INPUT_ROOT INVENTORY_SHA256')
 print(json.dumps(main(P(sys.argv[1]),sys.argv[2]),sort_keys=True,separators=(',',':')))
