// Causal, bounded cost simulation; never an authorization or freshness decision.
import {model} from './economics.mjs';
export function adaptiveCost(trace,capacity,holding){
  const m=model(trace,capacity,holding),history=new Map(),cache=new Map(),steps=[];
  let cost=0,hits=0,insertions=0,evictions=0;
  for(const [i,r] of m.rows.entries()){
    const before=[...cache.keys()],hit=cache.has(r.key),old=history.get(r.key);
    let charge=hit?r.hit:r.miss;hits+=Number(hit);
    const gap=old?i-old.index:0;
    // Use only past observed interval and conservative observed savings.
    const saving=old?Math.min(old.saving,Math.max(0,r.miss-r.hit)):0;
    const rent=r.size*holding;
    const eligible=!!old&&r.size<=capacity&&saving>0&&saving>=r.insert+gap*rent;
    // Each retained item expires after its predicted next use, even if not used.
    for(const [key,v] of cache)if(key===r.key||v.until<=i)cache.delete(key);
    if(eligible){
      const value=saving-(hit?0:r.insert)-gap*rent;
      const candidate={size:r.size,until:i+gap,value};
      const pool=[...cache.entries(),[r.key,candidate]];
      // Exact subset selection over at most eight identities, maximizing predicted net benefit.
      let best=[],bestValue=-1,bestSize=Infinity;
      for(let mask=0;mask<(1<<pool.length);mask++){
        const keep=pool.filter((_,j)=>mask&(1<<j));
        const size=keep.reduce((s,[,v])=>s+v.size,0),score=keep.reduce((s,[,v])=>s+v.value,0);
        if(size<=capacity&&(score>bestValue||(score===bestValue&&size<bestSize))){best=keep;bestValue=score;bestSize=size;}
      }
      const next=new Map(best);
      cache.clear();for(const [key,v] of next)cache.set(key,v);
      if(!hit&&cache.has(r.key)){charge+=r.insert;insertions++;}
    }
    evictions+=before.filter(key=>!cache.has(key)).length;
    history.set(r.key,{index:i,saving:Math.max(0,r.miss-r.hit)});
    const retained=[...cache.keys()].sort(),weight=[...cache.values()].reduce((s,v)=>s+v.size,0);
    charge+=weight*holding;cost+=charge;steps.push({hit,retained,weight,charge});
  }
  return {cost,hits,insertions,evictions,steps};
}
