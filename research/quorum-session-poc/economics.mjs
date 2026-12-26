// Bounded offline cost model. Keys are independently established reuse identities.
const uint=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
export function model(trace,capacity,holding){
  if(!Array.isArray(trace)||trace.length>64||!uint(capacity,64)||!uint(holding,1000000))throw Error('invalid cost model');
  const sizes=new Map(),rows=trace.map(r=>{
    if(!exact(r,['key','size','miss','hit','insert'])||typeof r.key!=='string'||!/^[a-f0-9]{64}$/.test(r.key)||!uint(r.size,64)||!r.size||!['miss','hit','insert'].every(k=>uint(r[k],1000000)))throw Error('invalid cost row');
    if(sizes.has(r.key)&&sizes.get(r.key)!==r.size)throw Error('identity size changed');sizes.set(r.key,r.size);return {...r};
  });
  if(sizes.size>8)throw Error('oracle identity limit');
  const keys=[...sizes.keys()].sort(),weights=keys.map(k=>sizes.get(k)),weight=mask=>weights.reduce((n,s,i)=>n+((mask&(1<<i))?s:0),0);
  return {rows:rows.map(r=>({...r,bit:1<<keys.indexOf(r.key)})),weight,capacity,holding};
}
// Enumerate feasible post-request subsets. No prefetch; insertion is possible only for the requested result.
function transitions(m,mask,r){
  const hit=!!(mask&r.bit),available=mask|r.bit,out=[];
  for(let s=available;;s=(s-1)&available){
    if(m.weight(s)<=m.capacity)out.push([s,(hit?r.hit:r.miss)+(!hit&&(s&r.bit)?r.insert:0)+m.weight(s)*m.holding]);
    if(!s)break;
  }
  return out;
}
export function optimalCost(trace,capacity,holding){
  const m=model(trace,capacity,holding);let costs=new Map([[0,0]]);
  for(const r of m.rows){const next=new Map();for(const [mask,c] of costs)for(const [s,d] of transitions(m,mask,r)){const v=c+d;if(v<(next.get(s)??Infinity))next.set(s,v);}costs=next;}
  return Math.min(...costs.values());
}
// Causal policies receive no future requests. Charge holding after every request, including the last.
export function policyCost(trace,capacity,holding,policy){
  const m=model(trace,capacity,holding);if(!['cold','always','repeat'].includes(policy))throw Error('unknown retention policy');
  let mask=0,cost=0,hits=0,insertions=0,evictions=0;const seen=new Set(),lru=[];
  for(const r of m.rows){const hit=!!(mask&r.bit);cost+=hit?r.hit:r.miss;hits+=Number(hit);
    if(hit){lru.splice(lru.indexOf(r.bit),1);lru.push(r.bit);}
    else if(policy!=='cold'&&(policy==='always'||seen.has(r.bit))&&r.size<=capacity){
      while(m.weight(mask|r.bit)>capacity){mask&=~lru.shift();evictions++;}
      mask|=r.bit;lru.push(r.bit);cost+=r.insert;insertions++;
    }
    seen.add(r.bit);cost+=m.weight(mask)*holding;
  }
  return {cost,hits,insertions,evictions};
}
