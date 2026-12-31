// Trusted historical partition manifest; no assertion of live federation or authority.
import {decodeMesh,sha} from '../research/offline-r17/web/selected-browser/artifact.mjs';
export const LIMITS=Object.freeze({catalog:32,resident:8,bytes:1500000,vertices:65536,faces:32768,staging:6000000});
const hash=/^[0-9a-f]{64}$/,name=/^[a-zA-Z0-9_-]{1,48}$/;
function vec(a){return Array.isArray(a)&&a.length===3&&a.every(n=>Number.isInteger(n)&&Math.abs(n)<=2176);}
// Compare the existing historical receipt fields for every catalog member,
// including regions not selected for residency. No new authority is minted.
function receiptVector(r){
 const token=(t,max)=>{if(!Number.isInteger(t?.seq)||t.seq<1||t.seq>max||typeof t.tag!=='string'||!hash.test(t.tag))throw Error('partition receipt');return [t.seq,t.tag];};
 const selection=token(r?.selection,32),frame=token(r?.frame,16),catalog=token(r?.catalog,1);
 if(selection[0]!==2*frame[0]||typeof r.stateHash!=='string'||!hash.test(r.stateHash)||typeof r.objectDigest!=='string'||!hash.test(r.objectDigest))throw Error('partition receipt');
 return JSON.stringify([selection,frame,catalog,r.stateHash,r.objectDigest]);
}
function overlaps(a,b){return a.min.every((v,i)=>v<b.max[i]&&b.min[i]<a.max[i]);}
export function validateManifest(input){
 const m=structuredClone(input);
 if(![1,2].includes(m?.version)||typeof m.id!=='string'||!hash.test(m.id)||!Array.isArray(m.partitions)||!m.partitions.length||m.partitions.length>LIMITS.catalog)throw Error('partition manifest');
 const seen=new Set();let commonReceipt;const p=m.partitions.map(e=>{
  if(!e||typeof e.id!=='string'||!name.test(e.id)||seen.has(e.id)||!Number.isInteger(e.bytes)||e.bytes<12||e.bytes>LIMITS.bytes||!hash.test(e.pin?.digest??''))throw Error('partition entry');
  if(e.transport!==undefined&&(!e.transport||e.transport.codec!=='gzip'||!Number.isInteger(e.transport.bytes)||e.transport.bytes<1||e.transport.bytes>=e.bytes))throw Error('partition transport');
  const b=e.pin.bounds;if(!vec(b?.min)||!vec(b?.max)||b.min.some((v,i)=>v>=b.max[i]))throw Error('partition bounds');
  const vector=receiptVector(e.pin.receipt);if(commonReceipt!==undefined&&vector!==commonReceipt)throw Error('incoherent partition receipts');commonReceipt=vector;
  seen.add(e.id);return e;
 }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 for(let i=0;i<p.length;i++)for(let j=0;j<i;j++)if(overlaps(p[i].pin.bounds,p[j].pin.bounds))throw Error('overlapping partition bounds');
 return {version:m.version,id:m.id,partitions:p};
}
// Canonical raw-asset commitment. Transport is deliberately excluded: the
// decompressed artifact must still match its exact committed digest and length.
function canonicalRaw(m){
 const partitions=m.partitions.map(e=>{
  const r=e.pin.receipt,t=x=>({seq:x.seq,tag:x.tag});
  return {id:e.id,bytes:e.bytes,pin:{digest:e.pin.digest,receipt:{selection:t(r.selection),frame:t(r.frame),catalog:t(r.catalog),stateHash:r.stateHash,objectDigest:r.objectDigest},bounds:{min:[...e.pin.bounds.min],max:[...e.pin.bounds.max]}}};
 });
 return {version:2,partitions};
}
export async function verifyManifest(input,expected){
 const m=validateManifest(input);
 if(m.version===1){if(expected!==undefined)throw Error('manifest version downgrade');return m;}
 if(typeof expected!=='string'||!hash.test(expected))throw Error('external manifest digest required');
 const exact=(v,required,optional=[])=>v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
 if(!exact(input,['version','id','partitions']))throw Error('manifest fields');
 for(const e of m.partitions){
  if(!exact(e,['id','bytes','pin'],['transport'])||!exact(e.pin,['digest','receipt','bounds'])||!exact(e.pin.bounds,['min','max'])||!exact(e.pin.receipt,['selection','frame','catalog','stateHash','objectDigest'])||!['selection','frame','catalog'].every(k=>exact(e.pin.receipt[k],['seq','tag']))||(e.transport!==undefined&&!exact(e.transport,['codec','bytes'])))throw Error('manifest fields');
 }
 const actual=await sha(new TextEncoder().encode(JSON.stringify(canonicalRaw(m))));
 if(actual!==expected||m.id!==expected)throw Error('manifest digest mismatch');
 return m;
}
// Produce the exact native SensorGraft graph-journal input, with a separate
// externally retained source receipt pin. No persistence authority in JS.
export async function prepareSpatialGraphCatalog(input,expectedCatalog,expectedSource){
 if(typeof expectedCatalog!=='string'||!hash.test(expectedCatalog)||typeof expectedSource!=='string'||!hash.test(expectedSource))throw Error('external graph pins required');
 const m=await verifyManifest(input,expectedCatalog),raw=canonicalRaw(m),receipt=raw.partitions[0].pin.receipt;
 const source=await sha(new TextEncoder().encode('turing/spatial-source/v1\0'+JSON.stringify(receipt)));
 if(source!==expectedSource)throw Error('graph source receipt mismatch');
 const bytes=new TextEncoder().encode(JSON.stringify({version:2,id:expectedCatalog,partitions:raw.partitions}));
 if(bytes.length>65536)throw Error('graph catalog byte budget');
 return {bytes,catalog:expectedCatalog,source,regions:raw.partitions.length,productionAdmission:false};
}
// Gzip is only a transport wrapper; the decoded TURMESH1 remains the authority-pinned object.
export async function unwrapPartition(data,entry){
 const n=entry.transport?.bytes??entry.bytes;
 if(!(data instanceof Uint8Array)||!(data.buffer instanceof ArrayBuffer)||data.byteLength!==n)throw Error('partition byte count');
 if(!entry.transport)return data;
 const output=new Uint8Array(entry.bytes);
 const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 let at=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(value.length>output.length-at)throw Error('expanded partition budget');output.set(value,at);at+=value.length;}}
 finally{await reader.cancel();reader.releaseLock();}
 if(at!==output.length)throw Error('expanded partition length');
 return output;
}
function payload(m){return m.vertices.byteLength+m.triangles.byteLength+m.faceRows.byteLength;}
export async function stagePartitions(manifest,ids,read,previous,expectedManifestDigest,{maxStagingBytes=LIMITS.staging,priorSingleBytes=0,priorCacheBytes=0}={}){
 if(!Number.isSafeInteger(maxStagingBytes)||maxStagingBytes<1||maxStagingBytes>LIMITS.staging||!Number.isSafeInteger(priorSingleBytes)||priorSingleBytes<0||priorSingleBytes>LIMITS.staging||!Number.isSafeInteger(priorCacheBytes)||priorCacheBytes<0||priorCacheBytes>LIMITS.bytes)throw Error("staging budget policy");
 const wanted=Array.isArray(ids)?[...ids]:ids;
 const m=await verifyManifest(manifest,expectedManifestDigest);ids=wanted;
 if(!Array.isArray(ids)||!ids.length||ids.length>LIMITS.resident||new Set(ids).size!==ids.length)throw Error('resident partition budget');
 const want=new Set(ids),entries=m.partitions.filter(e=>want.has(e.id));
 if(entries.length!==ids.length)throw Error('unknown partition');
 const bytes=entries.reduce((n,e)=>n+e.bytes,0);if(bytes>LIMITS.bytes)throw Error('resident byte budget');
 // Exact manifest identity includes all per-partition pins, not only the caller's id.
 const identity=JSON.stringify(m),old=previous?.identity===identity?previous.parts:new Map();
 const previousBytes=(previous?.metrics.retainedDecodedBytes??0)+priorSingleBytes+priorCacheBytes;
 const combinedBound=entries.reduce((n,e)=>n+(old.has(e.id)?payload(old.get(e.id)):e.bytes),0);
 const newBound=entries.reduce((n,e)=>n+(old.has(e.id)?0:e.bytes),0);
 const stagingUpperBound=previousBytes+newBound+combinedBound;
 if(stagingUpperBound>maxStagingBytes)throw Error("staging decoded budget");
 const parts=new Map();let reads=0,reused=0,vertices=0,faces=0,cell,transportReadBytes=0,canonicalReadBytes=0,expandedReads=0,newDecodedBytes=0;
 for(const e of entries){
  let mesh=old.get(e.id);
  if(mesh)reused++;else{
   const data=await read(e.id,e.transport?.bytes??e.bytes);
   mesh=await decodeMesh(await unwrapPartition(data,e),e.pin);reads++;transportReadBytes+=data.byteLength;canonicalReadBytes+=e.bytes;if(e.transport)expandedReads++;newDecodedBytes+=mesh.vertices.byteLength+mesh.triangles.byteLength+mesh.faceRows.byteLength;
  }
  if(cell!==undefined&&cell!==mesh.header.cell)throw Error('partition cell mismatch');cell=mesh.header.cell;
  vertices+=mesh.vertices.length/3;faces+=mesh.faceRows.length/4;
  if(vertices>LIMITS.vertices||faces>LIMITS.faces)throw Error('combined geometry budget');
  parts.set(e.id,mesh);
 }
 const combinedBytes=vertices*6+faces*32;
 const stagingDecodedBytes=previousBytes+newDecodedBytes+combinedBytes;
 if(stagingDecodedBytes>maxStagingBytes)throw Error("staging decoded budget");
 const v=new Int16Array(vertices*3),t=new Uint32Array(faces*6),f=new Int16Array(faces*4);let vi=0,ti=0,fi=0;
 for(const mesh of parts.values()){
  v.set(mesh.vertices,vi);f.set(mesh.faceRows,fi);for(const index of mesh.triangles)t[ti++]=index+vi/3;
  vi+=mesh.vertices.length;fi+=mesh.faceRows.length;
 }
 return {identity,manifest:m,parts,mesh:{vertices:v,triangles:t,faceRows:f,header:{indices:t.length,cell}},metrics:{resident:[...parts.keys()],encodedBytes:bytes,combinedDecodedBytes:v.byteLength+t.byteLength+f.byteLength,retainedDecodedBytes:2*(v.byteLength+t.byteLength+f.byteLength),reads,reused,transportReadBytes,canonicalReadBytes,expandedReads,newDecodedBytes,stagingDecodedBytes,stagingUpperBound,maxStagingBytes,evicted:[...(previous?.parts??new Map()).keys()].filter(id=>!old.has(id)||!parts.has(id))}};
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
