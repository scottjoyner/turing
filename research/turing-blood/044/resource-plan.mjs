// Research-only resource plan for verified raw voxel assets. No quality or admission authority.
import {decodeMesh,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {initial,move} from '../../offline-r17/web/selected-navigation/perspective.mjs';
import {verifyManifest,prepareSpatialGraphCatalog,selectResident,LIMITS} from '../../../web/spatial-partitions.js';
const enc=new TextEncoder(),hex=/^[0-9a-f]{64}$/;
const digest=x=>sha(enc.encode(JSON.stringify(x)));
function need(ok,msg){if(!ok)throw Error(msg);}
function exact(o,keys){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));}
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
async function checked(m,catalog,source){
 await prepareSpatialGraphCatalog(m,catalog,source);m=await verifyManifest(m,catalog);
 need(m.version===2&&m.partitions.every(e=>!e.transport),'raw metadata only');return m;
}
export async function certifyMetadata(input,catalog,source,read){
 const m=await checked(input,catalog,source),entries=[];let bytes=0;
 for(const e of m.partitions){
  bytes+=e.bytes;need(bytes<=LIMITS.catalog*LIMITS.bytes,'certification budget');
  const b=await read(e.id,e.bytes);need(b instanceof Uint8Array&&b.byteLength===e.bytes,'asset size');
  const mesh=await decodeMesh(b,e.pin);
  const vertices=mesh.vertices.length/3,faces=mesh.faceRows.length/4,payload=mesh.vertices.byteLength+mesh.triangles.byteLength+mesh.faceRows.byteLength;
  need(payload===vertices*6+faces*32&&payload<=e.bytes,'asset payload');
  entries.push({id:e.id,digest:e.pin.digest,bytes:e.bytes,vertices,faces,payload,cell:mesh.header.cell});
 }
 const metadata={schema:'turing.decoded-resource-metadata.v1',catalog,source,entries};
 return {metadata,pin:await digest(metadata),sourceAuthenticated:false,executionAuthorized:false};
}
export async function planResources(input,metadata,metadataPin,plan,planPin){
 // Snapshot all inputs before the first asynchronous verification.
 const m0=structuredClone(input),md=structuredClone(metadata),p=structuredClone(plan);
 need(hex.test(metadataPin??'')&&hex.test(planPin??'')&&await digest(md)===metadataPin&&await digest(p)===planPin,'external plan or metadata pin');
 need(exact(p,['schema','catalog','source','metadataPin','actions','cap','mode','cacheBudget','maxStagingBytes'])&&p.schema==='turing.fixed-resource-plan.v1'&&p.metadataPin===metadataPin,'plan identity');
 const m=await checked(m0,p.catalog,p.source);
 need(exact(md,['schema','catalog','source','entries'])&&md.schema==='turing.decoded-resource-metadata.v1'&&md.catalog===p.catalog&&md.source===p.source&&Array.isArray(md.entries)&&md.entries.length===m.partitions.length,'metadata identity');
 need(integer(p.cap,1,LIMITS.resident)&&['baseline','retained'].includes(p.mode)&&integer(p.cacheBudget,0,LIMITS.bytes)&&integer(p.maxStagingBytes,1,LIMITS.staging)&&(p.mode==='retained'||p.cacheBudget===0),'resource policy');
 need(Array.isArray(p.actions)&&p.actions.length<=63&&p.actions.every(a=>typeof a==='string'&&['left','right','forward','back','turn-left','turn-right','reset'].includes(a)),'trajectory');
 const entries=new Map();let cell;
 for(let i=0;i<m.partitions.length;i++){
  const e=m.partitions[i],v=md.entries[i];
  need(exact(v,['id','digest','bytes','vertices','faces','payload','cell'])&&v.id===e.id&&v.digest===e.pin.digest&&v.bytes===e.bytes,'metadata member');
  need(integer(v.vertices,0,LIMITS.vertices)&&integer(v.faces,0,LIMITS.faces)&&v.payload===v.vertices*6+v.faces*32&&v.payload<=v.bytes&&Number.isFinite(v.cell)&&v.cell>0,'metadata arithmetic');
  if(cell!==undefined)need(cell===v.cell,'mixed cell');cell=v.cell;entries.set(v.id,v);
 }
 const sum=(ids,k)=>ids.reduce((n,id)=>n+entries.get(id)[k],0);
 let resident=[],cache=[],camera=initial(),reads=0,bytes=0,peakStaging=0,peakUpper=0;
 const samples=[];
 for(const action of [null,...p.actions]){
  if(action!==null)camera=move(camera,action);
  const ids=selectResident(m,camera,{maxPartitions:p.cap}),same=resident.length===ids.length&&ids.every(id=>resident.includes(id));
  const prior=2*sum(resident,'payload')+sum(cache,'payload'),missing=ids.filter(id=>!resident.includes(id)&&!cache.includes(id));
  const combined=sum(ids,'payload'),added=sum(missing,'payload'),staging=prior+(same?0:added+combined);
  const upper=prior+(same?0:sum(missing,'bytes')+ids.reduce((n,id)=>n+entries.get(id)[missing.includes(id)?'bytes':'payload'],0));
  need(sum(ids,'vertices')<=LIMITS.vertices&&sum(ids,'faces')<=LIMITS.faces,'combined geometry budget');
  need(staging<=upper&&upper<=p.maxStagingBytes,'staging decoded budget');
  const hits=ids.filter(id=>cache.includes(id)).length;
  const next=p.mode==='retained'?[...cache.filter(id=>!ids.includes(id)),...resident.filter(id=>!ids.includes(id))]:[];
  while(sum(next,'payload')>Math.min(p.cacheBudget,p.maxStagingBytes-2*combined))next.shift();
  resident=ids;cache=next;reads+=missing.length;bytes+=sum(missing,'bytes');
  peakStaging=Math.max(peakStaging,staging);peakUpper=Math.max(peakUpper,upper);
  samples.push({camera,ids,reads:missing.length,transport:sum(missing,'bytes'),newDecodedBytes:added,cacheHits:hits,cache:sum(cache,'payload'),staging,stagingUpperBound:upper});
 }
 return {schema:'turing.resource-plan-result.v1',catalog:p.catalog,source:p.source,metadataPin,planPin,reads,bytes,peakStaging,peakUpper,samples,quality:null,qualityReason:'no independently verified visibility model for arbitrary voxel geometry',sourceAuthenticated:false,executionAuthorized:false,admission:'HOLD'};
}
export {digest};
