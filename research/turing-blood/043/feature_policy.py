"""Frozen, synthetic-fixture advisory preflight; no runtime/admission authority."""
import json,hashlib,pathlib,sys,collections
P=pathlib.Path
def need(ok,msg):
 if not ok:raise ValueError(msg)
def pinned(p,h,cap=1048576):
 b=p.read_bytes();need(len(b)<=cap and hashlib.sha256(b).hexdigest()==h,'input pin');return json.loads(b)
def main(root,pred_pin):
 frozen=pinned(root/'frozen-k.json','d256b1c1cb7c58e3b479255fddea4d396f6cf23663dc0fb94c5d7fb80e5aa1e6')
 pred=pinned(root/'prediction-5.json',pred_pin)
 need(pred['scene']==5 and len(pred['results'])==8,'fixture inventory')
 arms=pred['results'];need(len({(a['cap'],a['mode']) for a in arms})==8,'arm identity')
 # RSS allowance fixed from the five training worlds, with a declared 8MiB margin.
 # This is a historical abstention heuristic, NOT a memory guarantee.
 rss=73125888+8*1048576
 decisions=[];counts=collections.Counter()
 for x in frozen['decisions']:
  q,f,b,d,p,r=x['limits']
  eligible=[a for a in arms if a['aggregate']>=q and a['floor']>=f and a['bytes']<=b and a['decodes']<=d and a['partialUpper']<=p and rss<=r and a['executionAuthorized'] is False]
  a=min(eligible,key=lambda v:(v['bytes'],v['decodes'],v['partialUpper'],-v['floor'],-v['aggregate'],v['cap'],v['mode']),default=None)
  pick=None if a is None else [a['cap'],a['mode']]
  counts['HOLD' if pick is None else f'{pick[0]}:{pick[1]}']+=1
  decisions.append(dict(limits=x['limits'],review=pick,execution_authorized=False))
 return dict(schema='turing.fixture-feature-review.v1',scope='synthetic-rectangles-fixed-trajectory',prediction_sha256=pred_pin,rss_heuristic=rss,counts=dict(counts),decisions=decisions,execution_authorized=False,admission='HOLD')
if __name__=='__main__':print(json.dumps(main(P(sys.argv[1]),sys.argv[2]),sort_keys=True,separators=(',',':')))
