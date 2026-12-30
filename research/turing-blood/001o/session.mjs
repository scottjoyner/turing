// Research wrapper: one prepared catalog per committed streaming session.
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
import {createPreparedEngine} from '../001n/prepared.mjs';
export async function createPreparedSession(bytes,pin){
 const engine=await createPreparedEngine(bytes,pin);let active=null,pending=null,busy=false,closed=false,prepares=0,prepareUs=0;
 const runtime=createSpatialRuntime({shadowSelect:(m,c,p)=>{const current=pending??active;if(!current||m.version!==2||m.id!==current.pin)throw Error('prepared context mismatch');return current.prepared.blood(c,p);}});
 async function openStream(m,read,p={},expected){
  if(closed||busy)throw Error('session unavailable');busy=true;
  try{const snap=structuredClone(m),policy=structuredClone(p),t=performance.now();const prepared=await engine.preparePinned(snap,expected);prepareUs+=(performance.now()-t)*1000;prepares++;pending={pin:expected,prepared};
   const result=await runtime.openStream(snap,read,policy,expected);active=pending;return result;
  }finally{pending=null;busy=false;}
 }
 async function navigateStreamed(action){if(closed||busy||!active)throw Error('session unavailable');busy=true;try{return await runtime.navigateStreamed(action)}finally{busy=false}}
 function close(){if(busy)throw Error('session busy');closed=true;active=null;pending=null;}
 return Object.freeze({openStream,navigateStreamed,close,state:runtime.state,draw:runtime.draw,shadowStatus:runtime.shadowStatus,metrics:()=>({prepares,prepareUs,activePin:active?.pin??null,closed})});
}
