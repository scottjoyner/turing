import {estimateStereo} from '../depth-stereo/stereo.mjs';
import {fitPose} from '../depth-pose/pose.mjs';
import {encode,parse,digest} from '../depth-ingest/format.mjs';
const SHA=/^[a-f0-9]{64}$/;
const hashJson=v=>digest(new TextEncoder().encode(JSON.stringify(v)));
const DOMAIN='turing/estimated-frame-receipt/v1';
const VERSION={stereo:'581684b82f09f64adc9e761a422512d0b0c324ff',pose:'6efec3c37b0c40ff1d7c738c1e539da6656b7fca',wire:'0fff0ede4de70507f5656acdf063f24de9680d24'};
function raster(v){if(!(v instanceof Uint8Array)||!(v.buffer instanceof ArrayBuffer)||v.length!==4096)throw Error('raster contract');return new Uint8Array(v);}
function points(a){if(!Array.isArray(a)||a.length<4||a.length>128)throw Error('correspondence count');return Array.from(a,p=>{if(!Array.isArray(p)||p.length!==3||![0,1,2].every(i=>Number.isFinite(p[i])&&Math.abs(p[i])<=128))throw Error('point bounds');return [...p];});}
export async function sourceDigests({left,right,camera,world}){const a=raster(left),b=raster(right),c=points(camera),w=points(world);if(c.length!==w.length)throw Error('correspondence length');return {left:await digest(a),right:await digest(b),correspondences:await hashJson([c,w])};}
// Pins must originate independently of this computation. This binds supplied data,
// not camera metrology, capture identity, synchronization, or true correspondences.
export async function buildEstimatedFrame(input){
 const left=raster(input.left),right=raster(input.right),camera=points(input.camera),world=points(input.world);
 if(camera.length!==world.length)throw Error('correspondence length');
 const {seq,calibration={},stereo={},pose={},minAccepted=1024,pins={}}=input;
 const {fx,fy,cx,cy,cell,baseline}=calibration;
 const opts={fx,baseline,maxDisparity:stereo.maxDisparity??12,uniqueness:stereo.uniqueness??40,maxMeanSAD:stereo.maxMeanSAD??24,minTexture:stereo.minTexture??20};
 const fit={maxRms:pose.maxRms??.01,maxResidual:pose.maxResidual??.03};
 const pinned={left:pins.left,right:pins.right,correspondences:pins.correspondences};
 if(!Object.values(pinned).every(x=>typeof x==='string'&&SHA.test(x))||!Number.isInteger(minAccepted)||minAccepted<1||minAccepted>4096)throw Error('receipt admission');
 const got=await sourceDigests({left,right,camera,world});if(JSON.stringify(got)!==JSON.stringify(pinned))throw Error('source pin mismatch');
 const estimated=estimateStereo(left,right,opts),fitted=fitPose(camera,world,fit);
 if(estimated.reasons.accepted<minAccepted)throw Error('depth coverage refusal');
 const depth=Array.from(estimated.depth),bytes=encode({width:64,height:64,seq,fx,fy,cx,cy,cell,pose:fitted.pose,depth});
 // Recheck residuals on the actual serialized transform, not just FP64 fit.
 const decoded=parse(bytes),errors=camera.map((p,i)=>Math.hypot(...[0,1,2].map(k=>decoded.pose[4*k]*p[0]+decoded.pose[4*k+1]*p[1]+decoded.pose[4*k+2]*p[2]+decoded.pose[4*k+3]-world[i][k])));
 const rms=Math.sqrt(errors.reduce((s,x)=>s+x*x,0)/errors.length),maxResidual=Math.max(...errors);
 if(rms>fit.maxRms||maxResidual>fit.maxResidual)throw Error('wire pose residual refusal');
 const wireHash=await digest(bytes);
 const receipt={domain:DOMAIN,versions:{...VERSION},status:'SYNTHETIC_OR_SUPPLIED_RECTIFIED_INPUTS',seq,pins:pinned,calibration:{fx,fy,cx,cy,cell,baseline},stereo:opts,pose:fit,minAccepted,accepted:estimated.reasons.accepted,reasons:{...estimated.reasons},correspondences:camera.length,wireRms:rms,wireMaxResidual:maxResidual,wireHash};
 return {bytes,receipt,receiptHash:await hashJson(receipt)};
}
export async function verifyEstimatedFrame(input,expectedReceiptHash){if(typeof expectedReceiptHash!=='string'||!SHA.test(expectedReceiptHash))throw Error('trusted receipt required');const out=await buildEstimatedFrame(input);if(out.receiptHash!==expectedReceiptHash)throw Error('receipt mismatch');return out;}
// Derived evidence is returned to caller; the existing journal is the commit authority.
// Retaining the receipt and trusted head is a separate caller responsibility.
export async function appendEstimatedFrame(store,input,expectedReceiptHash,expectedHead){const h={seq:expectedHead?.seq,tag:expectedHead?.tag},out=await verifyEstimatedFrame(input,expectedReceiptHash);const state=await store.append(out.bytes,out.receipt.wireHash,h);return {...state,receipt:out.receipt,receiptHash:out.receiptHash};}
