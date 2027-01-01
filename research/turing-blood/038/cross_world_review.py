"""Pinned historical four-world scalar review; not native admission or prospective guarantees."""
import hashlib,itertools,json,pathlib,sys
P=pathlib.Path
PINS={"front.json":"192131b500a28cc230c721f6ed0d38516acd142698212942ccada617947c7342","oriented.json":"3d0a55cce05d2829c1bbf4035cf940719c2b1c4be43d02a20a7ff40eac13eba4"}
def need(ok,msg):
    if not ok: raise ValueError(msg)
def read(root):
    worlds={}
    for name,pin in PINS.items():
        raw=(root/name).read_bytes()
        need(len(raw)<=131072 and hashlib.sha256(raw).hexdigest()==pin,"input pin")
        r=json.loads(raw);need(r['status']=='PASS' and r['productionAdmission'] is False and len(r['rows'])==8,"scope")
        seen=set()
        for row in r['rows']:
            key=(name,row['scene']);cap=row['cap'];need(cap in (1,2,4,8) and (key,cap) not in seen,"inventory");seen.add((key,cap))
            q=row['quality'];need(len(q)==(18 if name=='front.json' else 19),"frames")
            for f in q:
                need(type(f['visible']) is int and type(f['correct']) is int and 0<=f['correct']<=f['visible']<=16384 and f['visible']>0 and f['extra']==0,"coverage bounds")
                need(f['bps']==10000*f['correct']//f['visible'],"frame coverage")
                need(f.get('colorWrong',0)==0,"color parity")
            visible=sum(f['visible'] for f in q);correct=sum(f['correct'] for f in q)
            need((visible,correct,10000*correct//visible,min(f['bps'] for f in q))==(row['visible'],row['correct'],row['aggregate'],row['floor']),"coverage summary")
            need(row['baseline']['reads']-row['retained']['reads']==row['cacheHits'] and 0<=row['retained']['bytes']<=row['baseline']['bytes'],"reader counters")
            need(0<=row['peakStagingUpperBound']<=6000000,"staging bound")
            worlds.setdefault(key,{})[cap]=row
    need(len(worlds)==4 and all(set(x)=={1,2,4,8} for x in worlds.values()),"world inventory")
    for rows in worlds.values():
        need(len({x['catalog'] for x in rows.values()})==1 and len({x['visible'] for x in rows.values()})==1,"world context")
        need(rows[8]['aggregate']==rows[8]['floor']==10000,"whole world")
    return worlds
def candidates(worlds,keys):
    result=[]
    for cap,mode in itertools.product((1,2,4,8),('baseline','retained')):
        rows=[worlds[k][cap] for k in keys]
        result.append(dict(cap=cap,mode=mode,aggregate=min(x['aggregate'] for x in rows),floor=min(x['floor'] for x in rows),reads=max(x[mode]['reads'] for x in rows),bytes=max(x[mode]['bytes'] for x in rows),sum_bytes=sum(x[mode]['bytes'] for x in rows)))
    return result
def choose(arms,l,ignore_floor=False):
    a,f,r,b=l
    eligible=[x for x in arms if x['aggregate']>=a and (ignore_floor or x['floor']>=f) and x['reads']<=r and x['bytes']<=b]
    return min(eligible,key=lambda x:(x['bytes'],x['sum_bytes'],x['reads'], -x['floor'],-x['aggregate'],x['cap'],x['mode']),default=None)
def passes(row,mode,l):
    a,f,r,b=l
    return row['aggregate']>=a and row['floor']>=f and row[mode]['reads']<=r and row[mode]['bytes']<=b
def main(root):
    worlds=read(root);keys=list(worlds)
    arms=candidates(worlds,keys);limits=list(itertools.product((3000,5000,7000,9000),(0,2500,5000,7000,9000),(2,4,6,8),(3000,6000,10000,15000)))
    results=[];holds=relaxed=0;loo_evaluated=loo_failed=loo_hold=0;checks=0
    for l in limits:
        chosen=choose(arms,l);no_floor=choose(arms,l,True)
        # Independent enumeration checks every original world, not envelope fields.
        direct=[]
        for cap,mode in itertools.product((1,2,4,8),('baseline','retained')):
            if all(passes(worlds[k][cap],mode,l) for k in keys):direct.append((cap,mode))
            checks+=len(keys)
        need(set(direct)=={(x['cap'],x['mode']) for x in arms if choose([x],l) is not None},"envelope parity")
        holds+=chosen is None;relaxed+=chosen is None and no_floor is not None
        folds=[]
        for k in keys:
            train=[x for x in keys if x!=k];c=choose(candidates(worlds,train),l)
            if c is None:loo_hold+=1;ok=None
            else:
                loo_evaluated+=1;ok=passes(worlds[k][c['cap']],c['mode'],l);loo_failed+=not ok
            folds.append(dict(held_out=list(k),review=None if c is None else [c['cap'],c['mode']],passes=ok))
        results.append(dict(limits=list(l),review=None if chosen is None else [chosen['cap'],chosen['mode']],aggregate_only=None if no_floor is None else [no_floor['cap'],no_floor['mode']],folds=folds,execution_authorized=False))
    return dict(schema="turing.cross-world-scalar-review.v1",scope="historical-four-synthetic-worlds",source_pins=PINS,worlds=[list(k) for k in keys],envelopes=arms,scenarios=len(limits),holds=holds,additional_floor_holds=relaxed,direct_world_candidate_checks=checks,loo=dict(folds=len(limits)*4,selected=loo_evaluated,failed=loo_failed,holds=loo_hold),decisions=results,source_authenticated=False,execution_authorized=False,admission="HOLD")
if __name__=='__main__':
    need(len(sys.argv)==2,"INPUT_ROOT")
    print(json.dumps(main(P(sys.argv[1])),sort_keys=True,separators=(',',':')))
