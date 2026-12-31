// Research-only prepared snapshot: never cache by caller-supplied manifest ID.
import {validateManifest,verifyManifest} from '../../../web/spatial-partitions.js';
import {sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
export async function createPreparedEngine(bytes,pin){
 if(!(bytes instanceof Uint8Array)||bytes.length>65536||!(/^[0-9a-f]{64}$/).test(pin))throw Error('module input');const copy=bytes.slice();if(await sha(copy)!==pin)throw Error('module digest');
 const m=await WebAssembly.compile(copy);if(WebAssembly.Module.imports(m).length)throw Error('module imports');const {exports:e}=await WebAssembly.instantiate(m);e.__wasm_call_ctors();const ptr=e.blood_alloc(1280,16)>>>0;if(!ptr)throw Error('scratch');let active=null;
 const q=v=>{if(!Number.isSafeInteger(v*4)||Math.abs(v)>2176)throw Error('coordinate');return BigInt(v*4+8704)};
 function prepareValidated(m){const parts=m.partitions;const rows=BigUint64Array.from(parts.flatMap(p=>{const b=p.pin.bounds;return [q(b.min[0]),q(b.max[0]),q(b.min[2]),q(b.max[2]),BigInt(p.bytes)]}));
 function policy(c,{maxPartitions=4,maxBytes=1500000}={}){if(!c||!Number.isInteger(maxPartitions)||maxPartitions<1||maxPartitions>8||!Number.isInteger(maxBytes)||maxBytes<12||maxBytes>1500000)throw Error('policy');return [q(c.x),q(c.z),maxPartitions,maxBytes]}
 function blood(c,p){const [x,z,cap,budget]=policy(c,p);if(active!==rows){new BigUint64Array(e.memory.buffer,ptr,rows.length).set(rows);active=rows;}const mask=e.turing_resident(ptr,rows.length,x,z,BigInt(cap),BigInt(budget));if(mask<0n||mask>=(1n<<BigInt(parts.length)))throw Error('kernel refused');return parts.filter((_,i)=>(mask&(1n<<BigInt(i)))!==0n).map(p=>p.id);}
 function js(c,p){const [,,cap,budget]=policy(c,p);const distance=e=>{const b=e.pin.bounds,dx=Math.max(b.min[0]-c.x,0,c.x-b.max[0]),dz=Math.max(b.min[2]-c.z,0,c.z-b.max[2]);return dx*dx+dz*dz};const ranked=[...parts].sort((a,b)=>distance(a)-distance(b)||(a.id<b.id?-1:a.id>b.id?1:0));const ids=[];let used=0;for(const e of ranked){if(ids.length===cap||used+e.bytes>budget)break;ids.push(e.id);used+=e.bytes}return ids.sort();}
 return Object.freeze({blood,js});}
 return Object.freeze({prepareFixture:m=>{const snapshot=validateManifest(m);if(snapshot.version!==1)throw Error('fixture only');return prepareValidated(snapshot)},preparePinned:async(m,expected)=>{const snapshot=structuredClone(m);if(snapshot.version!==2)throw Error('pin required');return prepareValidated(await verifyManifest(snapshot,expected))}});
}
