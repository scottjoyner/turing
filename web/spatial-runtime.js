// Thin browser host over the canonical selected-mesh and bounded perspective modules.
import {decodeMesh,sha} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../research/offline-r17/web/selected-navigation/perspective.mjs';
import {stagePartitions,selectResident,validateManifest,verifyManifest,LIMITS} from './spatial-partitions.js';
import {bloodShadowDigest} from './blood-residency-shadow.js';
export const MAX_WORLD_BYTES=1500000;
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
 let world=null,camera=initial(),revision=0,request=0,partitionBusy=false,stream=null;
 function state(){return {loaded:!!world,revision,camera:{...camera},digest:world?.digest??null,triangles:world?.mesh.header.indices/3||0,...(world?.partition?{partitions:structuredClone(world.partition.metrics)}:{}),streaming:!!stream};}
 function draw(){if(!world)throw Error('no admitted world');return render(world.mesh,camera);}
 async function load(bytes,pin){
  const ticket=++request;
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>MAX_WORLD_BYTES)throw Error('world budget');
  // Snapshot external authority pins before asynchronous digest verification.
  const expected=structuredClone(pin);
  const mesh=await decodeMesh(bytes,expected);
  const next=initial(),frame=render(mesh,next);
  if(ticket!==request)throw Error('superseded world load');
  world={mesh,digest:expected.digest};stream=null;camera=next;revision++;
  return {state:state(),frame};
 }
 function priorSingleBytes(){return world&&!world.partition?world.mesh.vertices.byteLength+world.mesh.triangles.byteLength+world.mesh.faceRows.byteLength:0;}
 async function loadPartitions(manifest,ids,read,expectedManifestDigest,policy={}){
  if(partitionBusy)throw Error('partition transaction busy');partitionBusy=true;const ticket=++request;
  try{const staged=await stagePartitions(manifest,ids,read,world?.partition,expectedManifestDigest,{maxStagingBytes:policy.maxStagingBytes,priorSingleBytes:priorSingleBytes()});
   const next=world?.partition?.identity===staged.identity?camera:initial(),frame=render(staged.mesh,next);
   if(ticket!==request)throw Error('superseded world load');
   world={mesh:staged.mesh,digest:staged.manifest.id,partition:staged};stream=null;camera=next;revision++;return {state:state(),frame};
  }finally{partitionBusy=false;}
 }
 async function transitionStream(config,next,opening){
  if(partitionBusy)throw Error('partition transaction busy');
  partitionBusy=true;const ticket=++request;let observation=null,outcome='aborted';
  try{
   if(opening){config={...config,manifest:await verifyManifest(config.manifest,config.expectedManifestDigest)};if(ticket!==request)throw Error('superseded world load');}
   const ids=selectResident(config.manifest,next,config.policy),old=world?.partition;
   observation=observe(config,next,ids,ticket);
   const same=!opening&&old&&ids.length===old.parts.size&&ids.every(id=>old.parts.has(id));
   // A stationary resident set needs no decode or combined-array reconstruction.
   const maxStagingBytes=config.policy.maxStagingBytes??LIMITS.staging;
   if(!Number.isSafeInteger(maxStagingBytes)||maxStagingBytes<1||maxStagingBytes>LIMITS.staging)throw Error("staging budget policy");
   if(same&&old.metrics.retainedDecodedBytes>maxStagingBytes)throw Error("staging decoded budget");
   const staged=same?{...old,metrics:{...old.metrics,reads:0,reused:ids.length,transportReadBytes:0,canonicalReadBytes:0,expandedReads:0,newDecodedBytes:0,stagingDecodedBytes:old.metrics.retainedDecodedBytes,stagingUpperBound:old.metrics.retainedDecodedBytes,maxStagingBytes,evicted:[],combinedReused:true}}:await stagePartitions(config.manifest,ids,config.read,old,config.expectedManifestDigest,{maxStagingBytes,priorSingleBytes:priorSingleBytes()});
   const frame=render(staged.mesh,next);
   if(ticket!==request)throw Error('superseded world load');
   world={mesh:staged.mesh,digest:staged.manifest.id,partition:staged};stream=config;camera=next;revision++;outcome='committed';
   return {state:state(),frame};
  }finally{retain(observation,outcome);partitionBusy=false;}
 }
 async function openStream(manifest,read,policy={},expectedManifestDigest){
  if(typeof read!=='function')throw Error('partition reader');
  const config={manifest:structuredClone(manifest),read,policy:structuredClone(policy),expectedManifestDigest};
  return transitionStream(config,initial(),true);
 }
 async function navigateStreamed(action){
  if(!stream)throw Error('no streaming world');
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
