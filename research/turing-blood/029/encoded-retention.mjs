import {prepareSpatialGraphCatalog} from '../../../web/spatial-partitions.js';
import {decodeMesh} from '../../offline-r17/web/selected-browser/artifact.mjs';
// Encoded asset retention, not an alternate decoded-mesh authority.
export async function createRetention(manifest,binding,budget,reader){
 if(!Number.isSafeInteger(budget)||budget<0||budget>1500000)throw Error('retention budget');
 if(!binding||!['catalog','source','anchorDigest','revision','kernel'].every(k=>typeof binding[k]==='string'&&/^[a-f0-9]{64}$/.test(binding[k])))throw Error('retention binding');
 const pin=Object.freeze({...binding}),m=structuredClone(manifest);
 await prepareSpatialGraphCatalog(m,pin.catalog,pin.source);
 if(m.partitions.some(e=>e.transport))throw Error('raw assets only');
 const entries=new Map(m.partitions.map(e=>[e.id,e])),cache=new Map();
 let held=0,peak=0,hits=0,misses=0,reads=0,transport=0,evictions=0,fetchMs=0,verifyMs=0,closed=false,busy=false;
 function check(current){if(closed)throw Error('retention closed');if(!current||Object.keys(pin).some(k=>current[k]!==pin[k]))throw Error('stale retention binding')}
 return Object.freeze({async read(id,n,current){
  check(current);if(busy)throw Error('retention busy');
  const e=entries.get(id);if(!e||n!==e.bytes)throw Error('asset outside pinned catalog');
  if(cache.has(id)){const b=cache.get(id);cache.delete(id);cache.set(id,b);hits++;return b.slice()}
  misses++;busy=true;
  try{
   let t=performance.now();const data=await reader(id,n);fetchMs+=performance.now()-t;reads++;
   if(!(data instanceof Uint8Array)||data.length!==n)throw Error('asset size');
   transport+=data.length;
   const b=Uint8Array.from(data);
   // Validate before retaining. The canonical runtime still decodes and verifies every requested asset.
   t=performance.now();await decodeMesh(b,e.pin);verifyMs+=performance.now()-t;
   check(current);
   if(n<=budget){while(held+n>budget){const first=cache.keys().next().value;held-=cache.get(first).length;cache.delete(first);evictions++}cache.set(id,b);held+=n;peak=Math.max(peak,held)}
   return b.slice();
  }finally{busy=false}
 },metrics(){return {held,peak,hits,misses,reads,transport,evictions,fetchMs,verifyMs}},close(){closed=true;cache.clear();held=0}});
}
