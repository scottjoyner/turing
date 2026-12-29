// Thin browser host over the canonical selected-mesh and bounded perspective modules.
import {decodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../research/offline-r17/web/selected-navigation/perspective.mjs';
import {stagePartitions,selectResident,validateManifest,verifyCoherentManifest} from './spatial-partitions.js';
export const MAX_WORLD_BYTES=1500000;
export function createSpatialRuntime(){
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
 async function loadPartitions(manifest,ids,read,expectedManifestDigest){
  if(partitionBusy)throw Error('partition transaction busy');partitionBusy=true;const ticket=++request;
  try{const wanted=Array.isArray(ids)?[...ids]:ids;const m=(manifest?.version===2||expectedManifestDigest!==undefined)?await verifyCoherentManifest(manifest,expectedManifestDigest):validateManifest(manifest);
   if(ticket!==request)throw Error('superseded world load');
   const staged=await stagePartitions(m,wanted,read,world?.partition);
   const next=world?.partition?.identity===staged.identity?camera:initial(),frame=render(staged.mesh,next);
   if(ticket!==request)throw Error('superseded world load');
   world={mesh:staged.mesh,digest:staged.manifest.id,partition:staged};stream=null;camera=next;revision++;return {state:state(),frame};
  }finally{partitionBusy=false;}
 }
 async function transitionStream(config,next,opening){
  if(partitionBusy)throw Error('partition transaction busy');
  partitionBusy=true;const ticket=++request;
  try{
   if(typeof config==='function')config=await config();
   if(ticket!==request)throw Error('superseded world load');
   const ids=selectResident(config.manifest,next,config.policy),old=world?.partition;
   const same=!opening&&old&&ids.length===old.parts.size&&ids.every(id=>old.parts.has(id));
   // A stationary resident set needs no decode or combined-array reconstruction.
   const staged=same?{...old,metrics:{...old.metrics,reads:0,reused:ids.length,evicted:[],combinedReused:true}}:await stagePartitions(config.manifest,ids,config.read,old);
   const frame=render(staged.mesh,next);
   if(ticket!==request)throw Error('superseded world load');
   world={mesh:staged.mesh,digest:staged.manifest.id,partition:staged};stream=config;camera=next;revision++;
   return {state:state(),frame};
  }finally{partitionBusy=false;}
 }
 async function openStream(manifest,read,policy={},expectedManifestDigest){
  if(typeof read!=='function')throw Error('partition reader');
  const opts=structuredClone(policy);
  return transitionStream(async()=>({manifest:(manifest?.version===2||expectedManifestDigest!==undefined)?await verifyCoherentManifest(manifest,expectedManifestDigest):validateManifest(manifest),read,policy:opts}),initial(),true);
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
 return Object.freeze({state,draw,load,loadPartitions,openStream,navigateStreamed,navigate});
}
