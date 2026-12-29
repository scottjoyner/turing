// Synthetic-only, source-bound stereo + supplied-correspondence pose fusion.
// Existing journal remains the sole durable frame commit authority.
import {estimateStereo} from '../depth-stereo/stereo.mjs';
import {fitPose} from '../depth-pose/pose.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {createStore} from '../depth-large-store/store.mjs';
const SHA=/^[a-f0-9]{64}$/,text=new TextEncoder();
const hash=v=>digest(text.encode(JSON.stringify(v)));
function bytes(v,min,max){if(!(v instanceof Uint8Array)||!(v.buffer instanceof ArrayBuffer)||v.length<min||v.length>max)throw Error('input bytes');return new Uint8Array(v);}
function pin(v){if(typeof v!=='string'||!SHA.test(v))throw Error('trusted digest');return v;}
function head(v){if(!v||!Number.isInteger(v.seq)||v.seq<0||v.seq>16)throw Error('trusted head');return {seq:v.seq,tag:pin(v.tag)};}
function exact(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Error('manifest schema');}
const num=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
export async function prepareFrame(input,expectedHead){
 const parent=head(expectedHead);
 if(parent.seq===16)throw Error('sequence capacity');
 const left=bytes(input.left,4096,4096),right=bytes(input.right,4096,4096),raw=bytes(input.manifest,1,32768),expected=pin(input.manifestDigest);
 if(await digest(raw)!==expected)throw Error('manifest digest');
 const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
 exact(m,['version','sourceClass','sequence','parent','leftDigest','rightDigest','intrinsics','baseline','cell','camera','world']);
 exact(m.parent,['seq','tag']);exact(m.intrinsics,['fx','fy','cx','cy']);
 if(m.version!=='turing/synthetic-temporal-input/v1'||m.sourceClass!=='synthetic-rectified'||m.sequence!==parent.seq+1||m.parent.seq!==parent.seq||m.parent.tag!==parent.tag)throw Error('source or parent binding');
 if(await digest(left)!==pin(m.leftDigest)||await digest(right)!==pin(m.rightDigest))throw Error('raster digest');
 const {fx,fy,cx,cy}=m.intrinsics;
 if(!num(fx,1,4096)||!num(fy,1,4096)||!num(cx,-64,128)||!num(cy,-64,128)||!num(m.cell,.125,4)||!num(m.baseline,.001,4))throw Error('calibration bounds');
 // Refuse noncanonical calibration rather than estimating with a different
 // numerical camera than the one the existing FP32 wire format will carry.
 if([fx,fy,cx,cy,m.cell].some(x=>Math.fround(x)!==x))throw Error('FP32 calibration binding');
 const s=estimateStereo(left,right,{fx,baseline:m.baseline,maxDisparity:12,uniqueness:40,maxMeanSAD:24,minTexture:20});
 if(s.reasons.accepted<1024)throw Error('stereo coverage admission');
 const p=fitPose(m.camera,m.world,{maxRms:.01,maxResidual:.03});
 const frame=encode({width:64,height:64,seq:m.sequence,fx,fy,cx,cy,cell:m.cell,pose:p.pose,depth:Array.from(s.depth)});
 const frameDigest=await digest(frame);
 const evidence={version:'turing/synthetic-temporal-estimate/v1',policy:'fixed-r55d1-v1',manifestDigest:expected,parent,sequence:m.sequence,leftDigest:m.leftDigest,rightDigest:m.rightDigest,frameDigest,frameBytes:frame.length,acceptedDepth:s.reasons.accepted,rejections:s.reasons,stereoWork:s.work,poseFit:{correspondences:p.correspondences,rms:p.rms,maxResidual:p.maxResidual},status:'SYNTHETIC_ESTIMATE_SUPPLIED_CORRESPONDENCES'};
 return {frame,frameDigest,evidence,evidenceDigest:await hash(evidence)};
}
export async function openTemporalFusion(config){
 const store=await createStore(config);
 async function append(input,expectedHead){
  const parent=head(expectedHead),p=await prepareFrame(input,parent);
  const result=await store.append(p.frame,p.frameDigest,parent);
  const receipt={version:'turing/synthetic-temporal-append/v1',estimateDigest:p.evidenceDigest,frameDigest:p.frameDigest,parent,head:result.head,stateHash:result.state.stateHash,projectedSamples:result.projectedSamples};
  // Return sidecar evidence only after successful store acknowledgment.
  // Caller must retain it; it is NOT atomically persisted with the journal.
  return {result,evidence:p.evidence,receipt,receiptDigest:await hash(receipt)};
 }
 return Object.freeze({append,materialize:store.materialize,view:store.view,recover:store.recover});
}
