import {prepareSpatialGraphCatalog,selectResident} from './spatial-partitions.js';
import {move} from '../research/offline-r17/web/selected-navigation/perspective.mjs';
import {sha} from '../research/offline-r17/web/selected-browser/artifact.mjs';
// Advisory, raw byte retention only. Canonical decode verifies every consumed asset.
export async function createReadAhead(manifest,binding,budget,reader,{predict=false}={}){
 if(!Number.isSafeInteger(budget)||budget<0||budget>1500000)throw Error('read-ahead budget');
 if(typeof reader!=='function'||typeof predict!=='boolean')throw Error('read-ahead configuration');
 const keys=['catalog','source','anchorDigest','revision','kernel'];
 const pin=Object.freeze(Object.fromEntries(keys.map(k=>[k,binding?.[k]])));
 if(keys.some(k=>typeof pin[k]!=='string'||!/^[a-f0-9]{64}$/.test(pin[k])))throw Error('read-ahead binding');
 const m=structuredClone(manifest);await prepareSpatialGraphCatalog(m,pin.catalog,pin.source);
 if(m.partitions.some(e=>e.transport))throw Error('raw assets only');
 const inventory=new Map(m.partitions.map(e=>[e.id,e])),cache=new Map();
 const catalogBytes=m.partitions.reduce((n,e)=>n+e.bytes,0);
 let held=0,reserved=0,peak=0,closed=false,pending=null,demandBusy=false;
 const stats={reads:0,transport:0,demandReads:0,prefetchReads:0,hits:0,prefetchHits:0,joins:0,prefetchErrors:0,evictions:0,skipped:0,unusedPrefetchEvictions:0,unusedPrefetchEvictedBytes:0,prefetchBytes:0,demandBytes:0,usefulPrefetchBytes:0,readyPrefetchHits:0,joinedPrefetchHits:0,fullResidencySkips:0,readerMs:0,verifyMs:0};
 function check(current){if(closed)throw Error('read-ahead closed');if(!current||keys.some(k=>current[k]!==pin[k]))throw Error('stale read-ahead binding')}
 function evict(){const id=cache.keys().next().value,item=cache.get(id);held-=item.bytes.length;if(item.prefetched&&!item.used){stats.unusedPrefetchEvictions++;stats.unusedPrefetchEvictedBytes+=item.bytes.length;}cache.delete(id);stats.evictions++;}
 function peakCheck(){if(held+reserved>budget)throw Error('retention accounting');peak=Math.max(peak,held+reserved)}
 function touch(id,joined=false){const item=cache.get(id);cache.delete(id);cache.set(id,item);if(item.prefetched&&!item.used){stats.prefetchHits++;stats.usefulPrefetchBytes+=item.bytes.length;if(joined)stats.joinedPrefetchHits++;else stats.readyPrefetchHits++;item.used=true}stats.hits++;return item.bytes.slice();}
 function admit(id,b,prefetched){if(b.length>budget-reserved)return;while(held+reserved+b.length>budget)evict();cache.set(id,{bytes:b,prefetched,used:!prefetched});held+=b.length;peakCheck()}
 async function fetchVerified(e,prefetched){
  stats.reads++;if(prefetched)stats.prefetchReads++;else stats.demandReads++;
  const t=performance.now(),data=await reader(e.id,e.bytes);stats.readerMs+=performance.now()-t;
  if(!(data instanceof Uint8Array)||!(data.buffer instanceof ArrayBuffer)||data.length!==e.bytes)throw Error('asset size');
  stats.transport+=data.length;if(prefetched)stats.prefetchBytes+=data.length;else stats.demandBytes+=data.length;const b=Uint8Array.from(data),v=performance.now();
  if(await sha(b)!==e.pin.digest)throw Error('asset digest');stats.verifyMs+=performance.now()-v;
  return b;
 }
 async function read(id,n,current){
  check(current);if(demandBusy)throw Error('read-ahead demand busy');
  const e=inventory.get(id);if(!e||e.bytes!==n)throw Error('asset outside pinned catalog');
  demandBusy=true;
  try{
   if(cache.has(id))return touch(id);
   if(pending?.id===id){stats.joins++;await pending.task;check(current);if(cache.has(id))return touch(id,true);}
   const b=await fetchVerified(e,false);check(current);admit(id,b,false);return b.slice();
  }finally{demandBusy=false;}
 }
 // Predict one step in the last observed direction, only after a successful frame.
 function suggest(camera,policy,lastAction,current){
  check(current);if(!predict||pending||demandBusy||!['left','right','forward','back','turn-left','turn-right'].includes(lastAction)){stats.skipped++;return false}
  // All regions fit the canonical policy; a directional prediction cannot add one.
  if(Number.isInteger(policy?.maxPartitions)&&policy.maxPartitions>=inventory.size&&policy.maxPartitions<=8&&Number.isInteger(policy.maxBytes)&&policy.maxBytes>=catalogBytes&&policy.maxBytes<=1500000){stats.fullResidencySkips++;stats.skipped++;return false}
  const now=new Set(selectResident(m,camera,policy)),next=selectResident(m,move(camera,lastAction),policy);
  const id=next.find(id=>!now.has(id)&&!cache.has(id));if(!id){stats.skipped++;return false}
  const e=inventory.get(id);
  // Speculation never evicts retained demand data. One outstanding reservation.
  if(held+e.bytes>budget){stats.skipped++;return false}
  reserved=e.bytes;peakCheck();const job={id,task:null};pending=job;
  job.task=(async()=>{try{const b=await fetchVerified(e,true);reserved=0;if(!closed)admit(id,b,true);}catch{stats.prefetchErrors++;}finally{reserved=0;pending=null;peakCheck()}})();
  return true;
 }
 return Object.freeze({read,suggest,async drain(){if(pending)await pending.task},metrics(){return {...stats,held,reserved,peak,pending:!!pending,unusedPrefetched:[...cache.values()].filter(x=>x.prefetched&&!x.used).length,unusedPrefetchHeldBytes:[...cache.values()].filter(x=>x.prefetched&&!x.used).reduce((n,x)=>n+x.bytes.length,0)}},close(){closed=true;cache.clear();held=0;}});
}
