// Experimental advisory-only module; caller supplies independently retained digest.
import {sha} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {validateManifest} from './spatial-partitions.js';
const moduleDigests=new WeakMap();
export function bloodShadowDigest(selector){return moduleDigests.get(selector)??null;}
export async function createBloodShadow(bytes,expectedDigest){
 if(!(bytes instanceof Uint8Array)||bytes.length>65536||typeof expectedDigest!=='string'||!(/^[0-9a-f]{64}$/).test(expectedDigest))throw Error('shadow module input');
 const copy=bytes.slice();if(await sha(copy)!==expectedDigest)throw Error('shadow module digest');
 const mod=await WebAssembly.compile(copy);if(WebAssembly.Module.imports(mod).length)throw Error('shadow imports');
 const {exports:e}=await WebAssembly.instantiate(mod);
 if(!(e.memory instanceof WebAssembly.Memory)||['__wasm_call_ctors','blood_alloc','turing_resident','__blood_last_trap_ptr'].some(k=>typeof e[k]!=='function'))throw Error('shadow ABI');
 e.__wasm_call_ctors();const ptr=e.blood_alloc(1280,16)>>>0;if(!ptr)throw Error('shadow scratch');
 const q=v=>{if(!Number.isSafeInteger(v*4)||Math.abs(v)>2176)throw Error('shadow coordinate');return BigInt(v*4+8704)};
 const select=(manifest,camera,{maxPartitions=4,maxBytes=1500000}={})=>{
  if(!camera||!Number.isInteger(maxPartitions)||maxPartitions<1||maxPartitions>8||!Number.isInteger(maxBytes)||maxBytes<12||maxBytes>1500000)throw Error('shadow policy');
  const parts=validateManifest(manifest).partitions;
  const rows=parts.flatMap(p=>{const b=p.pin.bounds;return [q(b.min[0]),q(b.max[0]),q(b.min[2]),q(b.max[2]),BigInt(p.bytes)]});
  new BigUint64Array(e.memory.buffer,ptr,rows.length).set(rows);
  const mask=e.turing_resident(ptr,rows.length,q(camera.x),q(camera.z),BigInt(maxPartitions),BigInt(maxBytes));
  if(mask<0n||mask>=(1n<<BigInt(parts.length)))throw Error('shadow refused');
  return parts.filter((p,i)=>(mask&(1n<<BigInt(i)))!==0n).map(p=>p.id);
 };
 moduleDigests.set(select,expectedDigest);return select;
}
