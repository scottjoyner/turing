// Trusted historical partition manifest; no assertion of live federation or authority.
import {decodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
export const LIMITS=Object.freeze({catalog:32,resident:8,bytes:1500000,vertices:65536,faces:32768});
const hash=/^[0-9a-f]{64}$/,name=/^[a-zA-Z0-9_-]{1,48}$/;
function vec(a){return Array.isArray(a)&&a.length===3&&a.every(n=>Number.isInteger(n)&&Math.abs(n)<=2176);}
function overlaps(a,b){return a.min.every((v,i)=>v<b.max[i]&&b.min[i]<a.max[i]);}
export function validateManifest(input){
 const m=structuredClone(input);
 if(m?.version!==1||typeof m.id!=='string'||!hash.test(m.id)||!Array.isArray(m.partitions)||!m.partitions.length||m.partitions.length>LIMITS.catalog)throw Error('partition manifest');
 const seen=new Set(),p=m.partitions.map(e=>{
  if(!e||typeof e.id!=='string'||!name.test(e.id)||seen.has(e.id)||!Number.isInteger(e.bytes)||e.bytes<12||e.bytes>LIMITS.bytes||!hash.test(e.pin?.digest??''))throw Error('partition entry');
  const b=e.pin.bounds;if(!vec(b?.min)||!vec(b?.max)||b.min.some((v,i)=>v>=b.max[i]))throw Error('partition bounds');
  seen.add(e.id);return e;
 }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 for(let i=0;i<p.length;i++)for(let j=0;j<i;j++)if(overlaps(p[i].pin.bounds,p[j].pin.bounds))throw Error('overlapping partition bounds');
 return {version:1,id:m.id,partitions:p};
}
export async function stagePartitions(manifest,ids,read,previous){
 const m=validateManifest(manifest);
 if(!Array.isArray(ids)||!ids.length||ids.length>LIMITS.resident||new Set(ids).size!==ids.length)throw Error('resident partition budget');
 const want=new Set(ids),entries=m.partitions.filter(e=>want.has(e.id));
 if(entries.length!==ids.length)throw Error('unknown partition');
 const bytes=entries.reduce((n,e)=>n+e.bytes,0);if(bytes>LIMITS.bytes)throw Error('resident byte budget');
 // Exact manifest identity includes all per-partition pins, not only the caller's id.
 const identity=JSON.stringify(m),old=previous?.identity===identity?previous.parts:new Map();
 const parts=new Map();let reads=0,reused=0,vertices=0,faces=0,cell;
 for(const e of entries){
  let mesh=old.get(e.id);
  if(mesh)reused++;else{
   const data=await read(e.id,e.bytes);if(!(data instanceof Uint8Array)||data.byteLength!==e.bytes)throw Error('partition byte count');
   mesh=await decodeMesh(data,e.pin);reads++;
  }
  if(cell!==undefined&&cell!==mesh.header.cell)throw Error('partition cell mismatch');cell=mesh.header.cell;
  vertices+=mesh.vertices.length/3;faces+=mesh.faceRows.length/4;
  if(vertices>LIMITS.vertices||faces>LIMITS.faces)throw Error('combined geometry budget');
  parts.set(e.id,mesh);
 }
 const v=new Int16Array(vertices*3),t=new Uint32Array(faces*6),f=new Int16Array(faces*4);let vi=0,ti=0,fi=0;
 for(const mesh of parts.values()){
  v.set(mesh.vertices,vi);f.set(mesh.faceRows,fi);for(const index of mesh.triangles)t[ti++]=index+vi/3;
  vi+=mesh.vertices.length;fi+=mesh.faceRows.length;
 }
 return {identity,manifest:m,parts,mesh:{vertices:v,triangles:t,faceRows:f,header:{indices:t.length,cell}},metrics:{resident:[...parts.keys()],encodedBytes:bytes,combinedDecodedBytes:v.byteLength+t.byteLength+f.byteLength,retainedDecodedBytes:2*(v.byteLength+t.byteLength+f.byteLength),reads,reused,evicted:[...(previous?.parts??new Map()).keys()].filter(id=>!old.has(id)||!parts.has(id))}};
}

// Deterministic nearest XZ-region policy, not a visibility or live catalog guarantee.
export function selectResident(manifest,camera,{maxPartitions=4,maxBytes=LIMITS.bytes}={}){
 const m=validateManifest(manifest);
 if(!camera||!Number.isFinite(camera.x)||!Number.isFinite(camera.z)||!Number.isInteger(maxPartitions)||maxPartitions<1||maxPartitions>LIMITS.resident||!Number.isInteger(maxBytes)||maxBytes<12||maxBytes>LIMITS.bytes)throw Error('streaming policy');
 const distance=e=>{
  const b=e.pin.bounds;
  const dx=Math.max(b.min[0]-camera.x,0,camera.x-b.max[0]),dz=Math.max(b.min[2]-camera.z,0,camera.z-b.max[2]);
  return dx*dx+dz*dz;
 };
 const ranked=[...m.partitions].sort((a,b)=>distance(a)-distance(b)||(a.id<b.id?-1:a.id>b.id?1:0));
 let bytes=0;const ids=[];
 for(const e of ranked){if(ids.length===maxPartitions)break;if(bytes+e.bytes>maxBytes)break;bytes+=e.bytes;ids.push(e.id);}
 if(!ids.length)throw Error('nearest partition exceeds streaming budget');
 return ids.sort();
}
