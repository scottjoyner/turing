import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
import {createPreparedBloodShadow} from '../../../web/blood-residency-shadow.js';
export async function createReceiptSession(bytes,pin){
 const controller=await createPreparedBloodShadow(bytes,pin);const runtime=createSpatialRuntime({shadowSelect:controller.select});let busy=false,closed=false;
 async function openStream(m,read,p={},expected){if(closed||busy)throw Error('session unavailable');busy=true;try{const snap=structuredClone(m),policy=structuredClone(p);await controller.stage(snap,expected);const result=await runtime.openStream(snap,read,policy,expected);controller.commit();return result;}finally{controller.abort();busy=false;}}
 async function navigateStreamed(action){if(closed||busy||!controller.activePin())throw Error('session unavailable');busy=true;try{return await runtime.navigateStreamed(action)}finally{busy=false}}
 function close(){if(busy)throw Error('session busy');closed=true;controller.close()}
 return Object.freeze({openStream,navigateStreamed,close,state:runtime.state,draw:runtime.draw,shadowStatus:runtime.shadowStatus,shadowEvidence:runtime.shadowEvidence,activePin:controller.activePin});
}
