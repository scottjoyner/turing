// Qualification receipts are reproducibility evidence, not signed attestations.
import {createHash} from 'node:crypto';
import {open} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {chooseCut} from './policy.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),HEX=/^[a-f0-9]{64}$/;
const methods=['point','clip','adaptive','r52a','rawClip'];
const finite=n=>Number.isFinite(n)&&n>0&&n<=1e12;
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
function stat(v,n){if(!v||!Array.isArray(v.samples)||v.samples.length!==n||v.samples.some(x=>!finite(x))||v.medianNs!==median(v.samples)||v.minNs!==Math.min(...v.samples)||v.maxNs!==Math.max(...v.samples))throw Error('invalid timing statistics');return v.medianNs;}
function order(v,n,labels){if(!Array.isArray(v)||v.length!==n||v.some(a=>!Array.isArray(a)||a.length!==labels.length||new Set(a).size!==labels.length||a.some(x=>!labels.includes(x))))throw Error('invalid execution order');}
function validate(d){
 if(d?.schema!=='turing/fleet-spatial-qualification/v1'||d.status!=='PASS'||d.productionAdmission!=='HOLD'||d.scope!=='synthetic-local-CPU-WASM'||typeof d.host!=='string'||!d.host||d.host.length>128||!HEX.test(d.moduleHash??'')||!Array.isArray(d.results)||d.results.length!==2)throw Error('invalid benchmark receipt');
 return d.results.map((r,i)=>{
  const frames=[4,16][i],q=r.query,o=r.open;
  if(r.frames!==frames||r.head?.seq!==frames||!HEX.test(r.head?.tag??'')||!HEX.test(r.stateHash??'')||r.voxels!==frames*4096||r.chunks!==Math.ceil(frames/8)*64||r.trainQueries!==96||r.holdoutQueries!==96||!Number.isInteger(r.oracleComparisons)||r.oracleComparisons<1||r.sourceUnchanged!==true||q?.rounds!==7||q.repetitions!==16||q.queriesPerRound!==96||o?.rounds!==7||r.calibrationSamples?.length!==96)throw Error('invalid workload evidence');
  const calibration=chooseCut(r.calibrationSamples);if(calibration.cut!==r.calibration?.cut||calibration.estimatedNs!==r.calibration?.estimatedNs||calibration.baselineNs!==r.calibration?.baselineNs)throw Error('calibration mismatch');
  order(q.order,7,methods);order(o.order,7,['checkpoint','replay']);
  const ns=Object.fromEntries(methods.map(k=>[k,stat(q.stats?.[k],7)])),opens={checkpoint:stat(o.stats?.checkpoint,7),replay:stat(o.stats?.replay,7)};
  const improvement=1-ns.adaptive/Math.min(ns.point,ns.clip,ns.rawClip),ratio=opens.checkpoint/opens.replay;
  const decision=calibration.cut>0&&improvement>=.10?'candidate-for-repeat':'retain-clip';
  if(q.adaptiveVsBestFixed!==improvement||o.checkpointReplayRatio!==ratio||q.decision!==decision)throw Error('derived result mismatch');
  return {frames,head:r.head,stateHash:r.stateHash,chunks:r.chunks,voxels:r.voxels,cut:calibration.cut,queryMedianNs:ns,openMedianNs:opens,adaptiveVsBestFixed:improvement,checkpointReplayRatio:ratio,decision,oracleComparisons:r.oracleComparisons};
 });
}
export function compareReceipts(inputs){
 if(!Array.isArray(inputs)||inputs.length!==2)throw Error('two independent runs required');
 const runs=inputs.map(validate),a=inputs[0],b=inputs[1];
 for(const k of ['host','platform','arch','node','moduleHash'])if(a[k]!==b[k])throw Error('runtime identity mismatch');
 const workloads=runs[0].map((x,i)=>{
  const y=runs[1][i];if(x.head.tag!==y.head.tag||x.stateHash!==y.stateHash||x.oracleComparisons!==y.oracleComparisons)throw Error('workload identity mismatch');
  const stable=x.cut===y.cut&&x.cut>0&&x.decision==='candidate-for-repeat'&&y.decision==='candidate-for-repeat';
  return {frames:x.frames,head:x.head,stateHash:x.stateHash,chunks:x.chunks,voxels:x.voxels,runs:[x,y],decision:stable?'repeat-on-independent-host':'retain-clip',checkpointDecision:x.checkpointReplayRatio<=.9&&y.checkpointReplayRatio<=.9?'repeat-on-independent-host':'no-latency-promotion'};
 });
 return {schema:'turing/fleet-spatial-comparison/v1',scope:a.scope,status:'PASS',productionAdmission:'HOLD',runtime:{host:a.host,platform:a.platform,arch:a.arch,node:a.node,moduleHash:a.moduleHash},workloads,defaultQueryStrategy:'clip',promotion:false};
}
async function load(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>262144)throw Error('receipt size');const b=Buffer.alloc(s.size+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size)throw Error('receipt changed');const raw=b.subarray(0,n);return {data:JSON.parse(raw.toString('utf8')),sha256:sha(raw)};}finally{await f.close();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==4)throw Error('usage: node receipt.mjs run1.json run2.json');
 const inputs=await Promise.all(process.argv.slice(2).map(load));if(inputs[0].sha256===inputs[1].sha256)throw Error('duplicate receipt');const out=compareReceipts(inputs.map(x=>x.data));
 console.log(JSON.stringify({...out,sourceReceiptSha256:inputs.map(x=>x.sha256)},null,2));
}
