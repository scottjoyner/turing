// Thin browser host over the canonical selected-mesh and bounded perspective modules.
import {decodeMesh,sha} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../research/offline-r17/web/selected-navigation/perspective.mjs';
import {stagePartitions,selectResident,validateManifest,verifyManifest,prepareSpatialGraphCatalog,LIMITS} from './spatial-partitions.js';
import {bloodShadowDigest} from './blood-residency-shadow.js';
export const MAX_WORLD_BYTES=1500000;
// Private retained geometry consists only of evicted, already verified decoded arrays.
// Never exposed to callers; no decoded copies or unverified transport are cached.
const bindingKeys=['catalog','source','anchorDigest','revision','kernel'];
const hex=/^[0-9a-f]{64}$/;
const payload=m=>m.vertices.byteLength+m.triangles.byteLength+m.faceRows.byteLength;
function bindingPin(v){
 if(!v||Object.keys(v).length!==bindingKeys.length||!bindingKeys.every(k=>typeof v[k]==='string'&&hex.test(v[k])))throw Error('retention binding');
 return Object.freeze(Object.fromEntries(bindingKeys.map(k=>[k,v[k]])));
}
function checkBinding(expected,current){
 const actual=bindingPin(current);
 if(bindingKeys.some(k=>actual[k]!==expected[k]))throw Error('stale retention binding');
}
function retentionPolicy(r){
 if(!r||!Number.isSafeInteger(r.budget)||r.budget<0||r.budget>LIMITS.bytes)throw Error('retention budget');
 return {budget:r.budget,binding:bindingPin(r.binding)};
}

export function createSpatialRuntime({shadowSelect}={}){
 const shadow={matches:0,mismatches:0,errors:0};
 const observations=[];let dropped=0;
 function shadowStatus(){return {...shadow};}
 async function shadowEvidence(){
  const payload={schema:'turing.shadow-observations.v1',authority:'advisory',dropped,records:structuredClone(observations)};
  return {payload,sha256:await sha(new TextEncoder().encode(JSON.stringify(payload)))};
 }
 function observe(config,next,ids,ticket){
  if(typeof shadowSelect!=='function')return null;
  const rec={ticket,baseRevision:revision,moduleDigest:bloodShadowDigest(shadowSelect),manifestVersion:config.manifest.version,manifestId:config.manifest.id,externalPin:config.expectedManifestDigest??null,camera:{...next},policy:{maxPartitions:config.policy.maxPartitions??4,maxBytes:config.policy.maxBytes??1500000},canonicalIds:[...ids],candidateIds:null,comparison:'error',elapsedUs:0};
  const start=performance.now();
  try{const out=shadowSelect(structuredClone(config.manifest),structuredClone(next),structuredClone(config.policy));
   if(Array.isArray(out)&&out.length<=8&&out.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(id)))rec.candidateIds=[...out];
   if(rec.candidateIds&&rec.candidateIds.length===ids.length&&rec.candidateIds.every((id,i)=>id===ids[i])){shadow.matches++;rec.comparison='match';}else{shadow.mismatches++;rec.comparison='mismatch';}
  }catch{shadow.errors++;}
  rec.elapsedUs=Math.max(0,Math.round((performance.now()-start)*1000));return rec;
 }
 function retain(rec,outcome){if(!rec)return;observations.push({...rec,outcome,committedRevision:outcome==='committed'?revision:null});if(observations.length>64){observations.shift();dropped++;}}
 let world=null,camera=initial(),revision=0,request=0,partitionBusy=false,stream=null,retained=new Map(),retentionBusy=false,singlePending=0;
 function state(){return {loaded:!!world,revision,camera:{...camera},digest:world?.digest??null,triangles:world?.mesh.header.indices/3||0,...(world?.partition?{partitions:structuredClone(world.partition.metrics)}:{}),streaming:!!stream};}
 function draw(){if(!world)throw Error('no admitted world');return render(world.mesh,camera);}
 const cacheBytes=()=>[...retained.values()].reduce((n,m)=>n+payload(m),0);
 async function load(bytes,pin){
  if(retentionBusy||(stream?.retention&&(partitionBusy||singlePending)))throw Error('retention transaction busy');
  if(stream?.retention){
   const budget=stream.policy.maxStagingBytes??LIMITS.staging;
   if((world?.partition?.metrics.retainedDecodedBytes??0)+cacheBytes()+(bytes?.byteLength??0)>budget)throw Error('staging decoded budget');
  }
  singlePending++;
  try{const ticket=++request;
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>MAX_WORLD_BYTES)throw Error('world budget');
  // Snapshot external authority pins before asynchronous digest verification.
  const expected=structuredClone(pin);
  const mesh=await decodeMesh(bytes,expected);
  const next=initial(),frame=render(mesh,next);
  if(ticket!==request)throw Error('superseded world load');
  world={mesh,digest:expected.digest};stream=null;retained=new Map();camera=next;revision++;
  return {state:state(),frame};
  }finally{singlePending--;}
 }
 function priorSingleBytes(){return world&&!world.partition?world.mesh.vertices.byteLength+world.mesh.triangles.byteLength+world.mesh.faceRows.byteLength:0;}
 async function loadPartitions(manifest,ids,read,expectedManifestDigest,policy={}){
  if(partitionBusy||stream?.retention&&singlePending)throw Error('partition transaction busy');partitionBusy=true;retentionBusy=!!stream?.retention;const ticket=++request;
  try{const staged=await stagePartitions(manifest,ids,read,world?.partition,expectedManifestDigest,{maxStagingBytes:policy.maxStagingBytes,priorSingleBytes:priorSingleBytes(),priorCacheBytes:cacheBytes()});
   const next=world?.partition?.identity===staged.identity?camera:initial(),frame=render(staged.mesh,next);
   if(ticket!==request)throw Error('superseded world load');
   world={mesh:staged.mesh,digest:staged.manifest.id,partition:staged};stream=null;retained=new Map();camera=next;revision++;return {state:state(),frame};
  }finally{partitionBusy=false;retentionBusy=false;}
 }
 async function transitionStream(config,next,opening){
  if(partitionBusy||(config.retention||stream?.retention)&&singlePending)throw Error('partition transaction busy');
  partitionBusy=true;retentionBusy=!!(config.retention||stream?.retention);const ticket=++request;let observation=null,outcome='aborted';
  try{
   if(opening){
    config={...config,manifest:await verifyManifest(config.manifest,config.expectedManifestDigest)};
    if(config.retention){
     const pin=config.retention.binding;
     if(pin.catalog!==config.expectedManifestDigest)throw Error('retention catalog mismatch');
     await prepareSpatialGraphCatalog(config.manifest,pin.catalog,pin.source);
    }
    if(ticket!==request)throw Error('superseded world load');
   }
   const ids=selectResident(config.manifest,next,config.policy),old=world?.partition;
   observation=observe(config,next,ids,ticket);
   const same=!opening&&old&&ids.length===old.parts.size&&ids.every(id=>old.parts.has(id));
   const maxStagingBytes=config.policy.maxStagingBytes??LIMITS.staging;
   if(!Number.isSafeInteger(maxStagingBytes)||maxStagingBytes<1||maxStagingBytes>LIMITS.staging)throw Error("staging budget policy");
   const held=cacheBytes();
   const cached=!opening&&config.retention?retained:new Map();
   const hits=ids.filter(id=>cached.has(id)).length;
   const previous=old&&cached.size?{...old,parts:new Map([...cached,...old.parts])}:old;
   if(same&&old.metrics.retainedDecodedBytes+held>maxStagingBytes)throw Error("staging decoded budget");
   const staged=same?{...old,metrics:{...old.metrics,reads:0,reused:ids.length,transportReadBytes:0,canonicalReadBytes:0,expandedReads:0,newDecodedBytes:0,stagingDecodedBytes:old.metrics.retainedDecodedBytes+held,stagingUpperBound:old.metrics.retainedDecodedBytes+held,maxStagingBytes,evicted:[],combinedReused:true}}:await stagePartitions(config.manifest,ids,config.read,previous,config.expectedManifestDigest,{maxStagingBytes,priorSingleBytes:priorSingleBytes(),priorCacheBytes:held});
   const frame=render(staged.mesh,next);
   if(ticket!==request)throw Error('superseded world load');
   // Build a new metadata map without copying decoded arrays or mutating the old cache.
   const newCache=new Map();
   if(config.retention){
    if(!opening&&old?.identity===staged.identity){
     for(const [id,m] of cached)if(!staged.parts.has(id))newCache.set(id,m);
     for(const [id,m] of old.parts)if(!staged.parts.has(id))newCache.set(id,m);
    }
    const limit=Math.min(config.retention.budget,maxStagingBytes-staged.metrics.retainedDecodedBytes);
    let bytes=[...newCache.values()].reduce((n,m)=>n+payload(m),0);
    for(const [id,m] of newCache){if(bytes<=limit)break;newCache.delete(id);bytes-=payload(m);}
    if(bytes+staged.metrics.retainedDecodedBytes>maxStagingBytes)throw Error('staging decoded budget');
    staged.metrics.cacheHits=hits;staged.metrics.retainedCacheBytes=bytes;staged.metrics.retainedCacheIds=[...newCache.keys()];
    staged.metrics.evicted=[...(old?.parts??new Map()).keys()].filter(id=>old.identity!==staged.identity||!staged.parts.has(id));
   }
   world={mesh:staged.mesh,digest:staged.manifest.id,partition:staged};stream=config;retained=newCache;camera=next;revision++;outcome='committed';
   return {state:state(),frame};
  }finally{retain(observation,outcome);partitionBusy=false;retentionBusy=false;}
 }
 async function openStream(manifest,read,policy={},expectedManifestDigest,retention){
  if(typeof read!=='function')throw Error('partition reader');
  const config={manifest:structuredClone(manifest),read,policy:structuredClone(policy),expectedManifestDigest,retention:retention===undefined?null:retentionPolicy(structuredClone(retention))};
  return transitionStream(config,initial(),true);
 }
 async function navigateStreamed(action,currentBinding){
  if(!stream)throw Error('no streaming world');
  if(stream.retention)checkBinding(stream.retention.binding,currentBinding);
  return transitionStream(stream,move(camera,action),false);
 }
 function navigate(action){
  if(stream||partitionBusy)throw Error('use transactional streaming navigation');
  if(!world)throw Error('no admitted world');
  const next=move(camera,action),frame=render(world.mesh,next);
  camera=next;return {state:state(),frame};
 }
 return Object.freeze({state,shadowStatus,shadowEvidence,draw,load,loadPartitions,openStream,navigateStreamed,navigate});
}
