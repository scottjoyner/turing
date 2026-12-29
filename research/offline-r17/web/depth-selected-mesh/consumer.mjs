// A provenance-gated immutable geometry consumer. No new journal or catalog ABI.
import {createHash} from 'node:crypto';
import {openSelectionAuthority} from '../depth-temporal-selection/authority.mjs';
import {openLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {openCatalogMesh} from '../depth-catalog-mesh/mesh.mjs';
const SHA=/^[a-f0-9]{64}$/,same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function head(h,max){if(!h||!Number.isInteger(h.seq)||h.seq<1||h.seq>max||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('exact completed token required');return {seq:h.seq,tag:h.tag};}
function bounds(b){const {min,max}=b??{},valid=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-2176&&v[i]<=2176);if(!valid(min)||!valid(max)||min.some((v,i)=>v>=max[i]))throw Error('mesh bounds');return {min:[...min],max:[...max]};}
const copyMesh=m=>({...m,head:{...m.head},vertices:m.vertices.slice(),triangles:m.triangles.slice(),faceRows:m.faceRows.slice(),metrics:{...m.metrics}});
export async function openSelectedMesh({catalog,partitions}){
 if(!Array.isArray(partitions)||partitions.length<1||partitions.length>8)throw Error('selection partition budget');
 const pins=partitions.map(p=>({id:p.id,selection:head(p.selection,32),frame:head(p.frame,16),objectDigest:p.objectDigest,config:p.config}));
 if(pins.some(p=>typeof p.id!=='string'||!SHA.test(p.objectDigest??''))||new Set(pins.map(p=>p.id)).size!==pins.length)throw Error('partition pin');
 const expected=head(catalog.expectedHead,1);
 // Copy locator and module byte inputs; authority configuration itself is trusted.
 const cfg={...catalog,expectedHead:expected,locators:catalog.locators.map(l=>({...l,moduleBytes:new Uint8Array(l.moduleBytes)}))};
 const view=await openLargeCatalog(cfg),manifest=view.manifest();
 if(manifest.partitions.length!==pins.length)throw Error('selection catalog coverage');
 const authorities=[];
 for(const part of manifest.partitions){
  const p=pins.find(x=>x.id===part.id),l=cfg.locators.find(x=>x.id===part.id);
  if(!p||!same(p.frame,part.head)||p.config.journal.stream!==part.stream||p.config.journal.moduleHash!==part.moduleHash||(p.config.journal.maxChunks??128)!==part.maxChunks||p.config.journal.key!==l.key||p.config.journal.dir!==l.dir||p.config.dir!==l.checkpointDir)throw Error('selection partition binding');
  const authority=await openSelectionAuthority({...p.config,minimumSelection:p.selection});
  authorities.push({p,authority});
 }
 async function verify(){
  const rows=[];for(const {p,authority} of authorities){const a=await authority.inspect();if(a.pending||a.journalPending||!a.completed||!same(a.selection,p.selection)||!same(a.frame,p.frame)||a.completed.objectDigest!==p.objectDigest)throw Error('pending or stale provenance');rows.push({id:p.id,selection:{...p.selection},frame:{...p.frame},objectDigest:p.objectDigest,stateHash:a.completed.stateHash});}
  return rows;
 }
 const verified=await verify(),summary=await view.summarize();for(const p of summary.partitions)if(verified.find(v=>v.id===p.id)?.stateHash!==p.stateHash)throw Error('catalog state binding');
 const engine=await openCatalogMesh(cfg);let cache=null,busy=false;
 async function mesh(region){
  const b=bounds(region),k=hash(b);if(busy)throw Error('mesh busy');busy=true;
  try{
   // Revalidate all partitions, even outside the requested region. Historical
   // authority.inspect performs full journal replay; cache saves geometry only.
   const before=await verify();let result,hit=false;
   if(cache&&cache.key===k){result=copyMesh(cache.mesh);hit=true;}else result=await engine.mesh(b);
   const after=await verify();if(hash(before)!==hash(after))throw Error('provenance changed');
   if(!hit)cache={key:k,mesh:copyMesh(result)};
   const receipt={domain:'turing/selected-mesh/v1',catalogHead:{...expected},partitions:after,bounds:b,geometryHash:hash([Array.from(result.vertices),Array.from(result.triangles),Array.from(result.faceRows)])};
   return {...result,receipt,receiptDigest:hash(receipt),reuse:{geometryCacheHit:hit,meshBuilds:hit?0:1,authorityInspections:2*authorities.length,meshProjectionVisits:hit?0:result.metrics.projectedSamples}};
  }finally{busy=false;}
 }
 return Object.freeze({mesh,manifest:()=>structuredClone(manifest)});
}
