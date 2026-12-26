import {digest,parse} from '../depth-ingest/format.mjs';
import {encodeCheckpoint,decodeCheckpoint} from '../depth-large/checkpoint.mjs';
const SHA=/^[a-f0-9]{64}$/,DOMAIN='turing/large-chunk-world/v1';
const hash=v=>digest(new TextEncoder().encode(JSON.stringify(v)));
export const LIMITS=Object.freeze({frames:16,chunks:128,cellsPerChunk:512,bytesPerChunk:2048,projectorBytes:262144,frameBytes:16480});
const valid=p=>p.every(v=>Number.isInteger(v)&&v>=-128&&v<128);
const chunkId=([x,y,z])=>((z>>3)+16)*1024+((y>>3)+16)*32+(x>>3)+16;
const slot=([x,y,z])=>(z&7)*64+(y&7)*8+(x&7);
const origin=id=>[((id&31)-16)*8,(((id>>5)&31)-16)*8,((id>>10)-16)*8];
// Internal seed commitment must be supplied by the authenticated journal.
export async function createWorld(moduleBytes,moduleHash,{maxChunks=128,seed}={}){
 const restored=seed===undefined?null:{bytes:new Uint8Array(seed.bytes),frames:structuredClone(seed.frames),expectedStateHash:seed.expectedStateHash};
 if(!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>LIMITS.chunks)throw Error('chunk budget');
 if(!(moduleBytes instanceof Uint8Array)||!(moduleBytes.buffer instanceof ArrayBuffer)||moduleBytes.length<8||moduleBytes.length>65536||typeof moduleHash!=='string'||!SHA.test(moduleHash))throw Error('module contract');
 const bin=new Uint8Array(moduleBytes);if(await digest(bin)!==moduleHash)throw Error('module digest');
 const mod=await WebAssembly.compile(bin);if(WebAssembly.Module.imports(mod).length)throw Error('module imports');const m=(await WebAssembly.instantiate(mod)).exports;
 if(!(m.memory instanceof WebAssembly.Memory)||!(m.memory.buffer instanceof ArrayBuffer)||m.memory.buffer.byteLength!==LIMITS.projectorBytes||['reset','put_depth','put_pose','project','coord'].some(k=>typeof m[k]!=='function'))throw Error('project ABI');
 let chunks=new Map(),cell=null,accepted=[],occupied=0,observations=0,busy=false,stateHash=await hash([DOMAIN,moduleHash,maxChunks,null,[],await digest(new Uint8Array())]);
 let projectedSamples=0;
 if(restored){
  const s=await decodeCheckpoint(restored.bytes,{moduleHash,maxChunks,frames:restored.frames,expectedStateHash:restored.expectedStateHash});
  const v=new DataView(restored.bytes.buffer);for(let i=0;i<s.chunks;i++){const off=84+i*2052,id=v.getUint32(off,true),a=new Uint32Array(512);for(let k=0;k<512;k++)a[k]=v.getUint32(off+4+k*4,true);chunks.set(id,a);}
  cell=s.cell;accepted=s.accepted;occupied=s.occupied;observations=s.observations;stateHash=s.stateHash;
 }
 const snapshot=()=>({seq:accepted.length,stateHash,cell,accepted:[...accepted],chunks:chunks.size,occupied,observations,chunkPayloadBytes:chunks.size*LIMITS.bytesPerChunk});
 async function append(input,expectedHash){
  if(busy)throw Error('world busy');if(accepted.length===LIMITS.frames)throw Error('frame capacity');busy=true;
  try{if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<100||input.length>LIMITS.frameBytes)throw Error('frame bytes');const b=new Uint8Array(input);
   if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(b)!==expectedHash)throw Error('frame digest');const f=parse(b);if(f.seq!==accepted.length+1)throw Error('sequence');if(cell!==null&&cell!==f.cell)throw Error('cell mismatch');
   m.reset();f.pose.forEach((v,i)=>{if(m.put_pose(i,v)!==0)throw Error('pose admission');});f.depth.forEach((v,i)=>{if(m.put_depth(i,v)!==0)throw Error('depth admission');});const n=m.project(f.width,f.height,f.fx,f.fy,f.cx,f.cy,f.cell);projectedSamples+=f.depth.length;if(n<0||n>f.depth.length)throw Error('projection');
   const next=new Map(chunks),touched=new Set();let count=occupied;
   for(let i=0;i<n;i++){const p=[m.coord(i,0),m.coord(i,1),m.coord(i,2)];if(!valid(p))throw Error('coordinate');const id=chunkId(p),k=slot(p);if(!touched.has(id)){if(!next.has(id)&&next.size===maxChunks)throw Error('chunk capacity');next.set(id,next.has(id)?next.get(id).slice():new Uint32Array(512));touched.add(id);}const a=next.get(id);if(!a[k])count++;if(++a[k]>65536)throw Error('counter capacity');}
   const ids=[...next.keys()].sort((a,b)=>a-b),raw=new Uint8Array(ids.length*2052),view=new DataView(raw.buffer);let sum=0;
   for(const [i,id] of ids.entries()){view.setUint32(i*2052,id,true);const a=next.get(id);for(let k=0;k<512;k++){view.setUint32(i*2052+4+4*k,a[k],true);sum+=a[k];}}
   if(sum!==observations+n)throw Error('observation conservation');const history=[...accepted,n],tag=await hash([DOMAIN,moduleHash,maxChunks,f.cell,history,await digest(raw)]);
   chunks=next;cell=f.cell;accepted=history;occupied=count;observations=sum;stateHash=tag;return snapshot();
  }finally{m.reset();busy=false;}
 }
 function countAt(x,y,z){const p=[x,y,z];if(!valid(p))throw Error('coordinate');return chunks.get(chunkId(p))?.[slot(p)]??0;}
 function voxels(){const rows=[];for(const id of [...chunks.keys()].sort((a,b)=>a-b)){const [x,y,z]=origin(id),a=chunks.get(id);for(let k=0;k<512;k++)if(a[k])rows.push([x+(k&7),y+((k>>3)&7),z+(k>>6),a[k]]);}return rows;}
 function query({min,max,limit=4096}){
  const validBound=p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isInteger(v)&&v>=-128&&v<=128);
  if(!validBound(min)||!validBound(max)||min.some((v,i)=>v>=max[i])||!Number.isInteger(limit)||limit<1||limit>4096)throw Error('query bounds');
  const rows=[];let scannedChunks=0,scannedCounters=0;
  for(const [id,a] of chunks){const o=origin(id);if(o.some((v,i)=>v>=max[i]||v+8<=min[i]))continue;scannedChunks++;
   for(let z=Math.max(min[2],o[2]);z<Math.min(max[2],o[2]+8);z++)for(let y=Math.max(min[1],o[1]);y<Math.min(max[1],o[1]+8);y++)for(let x=Math.max(min[0],o[0]);x<Math.min(max[0],o[0]+8);x++){scannedCounters++;const n=a[slot([x,y,z])];if(n){if(rows.length===limit)throw Error('query capacity');rows.push([x,y,z,n]);}}
  }
  rows.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]);return {voxels:rows,scannedChunks,scannedCounters};
 }
 function checkpoint(){const ids=[...chunks.keys()].sort((a,b)=>a-b),raw=new Uint8Array(ids.length*2052),v=new DataView(raw.buffer);for(const [i,id] of ids.entries()){v.setUint32(i*2052,id,true);const a=chunks.get(id);for(let k=0;k<512;k++)v.setUint32(i*2052+4+4*k,a[k],true);}return encodeCheckpoint(snapshot(),raw);}
 return Object.freeze({append,snapshot,countAt,voxels,checkpoint,query,metrics:()=>({projectedSamples})});
}
