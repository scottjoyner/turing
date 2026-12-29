// Thin browser host over the canonical selected-mesh and bounded perspective modules.
import {decodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../research/offline-r17/web/selected-navigation/perspective.mjs';
export const MAX_WORLD_BYTES=1500000;
export function createSpatialRuntime(){
 let world=null,camera=initial(),revision=0,request=0;
 function state(){return {loaded:!!world,revision,camera:{...camera},digest:world?.digest??null,triangles:world?.mesh.header.indices/3||0};}
 function draw(){if(!world)throw Error('no admitted world');return render(world.mesh,camera);}
 async function load(bytes,pin){
  const ticket=++request;
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>MAX_WORLD_BYTES)throw Error('world budget');
  // Snapshot external authority pins before asynchronous digest verification.
  const expected=structuredClone(pin);
  const mesh=await decodeMesh(bytes,expected);
  const next=initial(),frame=render(mesh,next);
  if(ticket!==request)throw Error('superseded world load');
  world={mesh,digest:expected.digest};camera=next;revision++;
  return {state:state(),frame};
 }
 function navigate(action){
  if(!world)throw Error('no admitted world');
  const next=move(camera,action),frame=render(world.mesh,next);
  camera=next;return {state:state(),frame};
 }
 return Object.freeze({state,draw,load,navigate});
}
