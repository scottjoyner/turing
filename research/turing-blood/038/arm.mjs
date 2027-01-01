import {createSpatialRuntime} from '/web/spatial-runtime.js';
import {createBloodShadow} from '/web/blood-residency-shadow.js';
const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label)};
const check=(ok,label)=>{if(!ok)throw Error(label)};
const get=async p=>{const r=await fetch(p);if(!r.ok)throw Error(p);return r};
const json=async p=>(await get(p)).json(), bytes=async p=>new Uint8Array(await(await get(p)).arrayBuffer());
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const hashFrame=async f=>({pixels:await sha(f.pixels),depth:await sha(f.depth.buffer),faces:await sha(f.faces.buffer),visits:f.visits,clipped:f.clipped});
function state(s){const x=structuredClone(s);delete x.partitions.transportReadBytes;return x}
const wait=async fn=>{for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw Error('DOM timeout')};
const status=document.querySelector('#spatial-status'),canvas=document.querySelector('#spatial-view'),button=document.querySelector('#open-stream');
const domState=()=>JSON.parse(status.textContent);
const domHash=()=>sha(canvas.getContext('2d').getImageData(0,0,128,128).data);
const results=[];
const pressureMiB=__PRESSURE_MIB__;
const perturbation=new Uint8Array(pressureMiB*1048576);for(let i=0;i<perturbation.length;i+=4096)perturbation[i]=i/4096%251;
const checkPressure=()=>{for(let i=0;i<perturbation.length;i+=4096)check(perturbation[i]===i/4096%251,'allocation integrity')};checkPressure();
try{
const wasm=await bytes('/bitmask.wasm');
for(const layout of [__LAYOUT__]){
 const dir='/layouts/'+layout+'/',m=await json(dir+'manifest.json'),cfg=await json(dir+'fixture-config.json'),oracle=await json(dir+'oracle.json'),pin=cfg.binding.catalog;
 check(await sha(await bytes(dir+'oracle.json'))===cfg.oracleHash,'oracle pin');
 check(await sha(await bytes(dir+'manifest.json'))===cfg.manifestFileHash,'manifest file pin');
 const data=new Map();for(const p of m.partitions)data.set(p.id,await bytes(dir+p.id+'.bin'));
 const read=async(id,n)=>{const b=data.get(id);check(b&&b.length===n,'read bounds');return b.slice()};
 for(const pi of [__PI__]){
  for(const mode of [__MODE__]){
  const policy=oracle.policies[pi],shadow=await createBloodShadow(wasm,cfg.binding.kernel),rt=createSpatialRuntime({shadowSelect:shadow});
  let reads=0,transport=0;const counted=async(id,n)=>{reads++;transport+=n;return read(id,n)};
  const opt=mode==='decoded'?{binding:cfg.binding,budget:150000}:undefined;let peakPartial=0,peakCache=0;const started=performance.now();
  let r=await rt.openStream(m,counted,policy,pin,opt);
  for(let i=0;i<oracle.frames[pi].length;i++){
   if(i)r=await rt.navigateStreamed(oracle.actions[i-1]);
   const o=oracle.frames[pi][i];eq(state(r.state),o.state,'runtime state '+layout+':'+pi+':'+i);
   const cache=rt.retentionStatus()?.held??0;peakCache=Math.max(peakCache,cache);peakPartial=Math.max(peakPartial,r.state.partitions.stagingDecodedBytes+cache+r.frame.pixels.byteLength+r.frame.depth.byteLength+r.frame.faces.byteLength);checkPressure();
   const f=await hashFrame(r.frame);for(const k of Object.keys(f))eq(f[k],o[k],'runtime '+k);
  }
  const runtimeMs=performance.now()-started;const e=await rt.shadowEvidence();check(e.payload.records.length===oracle.actions.length+1&&e.payload.dropped===0,'observation count');
  check(e.payload.records.every(x=>x.comparison==='match'&&x.outcome==='committed'),'Blood comparison');
  check(await sha(new TextEncoder().encode(JSON.stringify(e.payload)))===e.sha256,'observation digest');
  let domFrames=0,retentionControls=0;
  if(mode==='baseline'){
  // Real existing top-level UI controls, separate from advisory runtime.
  const dt=new DataTransfer();for(const [id,b] of data)dt.items.add(new File([b],id+'.bin'));
  document.querySelector('#partition-files').files=dt.files;
  document.querySelector('#partition-manifest').value=JSON.stringify(m);
  document.querySelector('#manifest-pin').value=pin;
  document.querySelector('#stream-cap').value=String(policy.maxPartitions);
  const prior=status.textContent.startsWith('{')?domState().revision:0;
  button.click();await wait(()=>!button.disabled&&status.textContent.startsWith('{')&&domState().revision===prior+1);
  for(let i=0;i<oracle.actions.length+1;i++){
   if(i){const rev=domState().revision;document.querySelector('[data-action="'+oracle.actions[i-1]+'"]').click();await wait(()=>status.textContent.startsWith('{')&&domState().revision===rev+1)}
   const o=oracle.frames[pi][i];const d=domState();eq(d.camera,o.state.camera,'DOM camera');eq(d.partitions.resident,o.state.partitions.resident,'DOM residency');eq(d.triangles,o.state.triangles,'DOM triangles');eq(await domHash(),o.pixels,'DOM canvas pixels');
  }
  const before=domState(),beforeHash=await domHash();document.querySelector('#manifest-pin').value='0'.repeat(64);button.click();
  await wait(()=>!button.disabled&&status.textContent.includes('Retained state:'));
  eq(JSON.parse(status.textContent.split('Retained state: ')[1]),before,'bad pin retained state');eq(await domHash(),beforeHash,'bad pin canvas');
  document.querySelector('#manifest-pin').value=pin;
  // Restore the prior DOM state text for next loop via valid open.
  button.click();await wait(()=>!button.disabled&&status.textContent.startsWith('{')&&domState().revision===before.revision+1);
  domFrames=oracle.actions.length+1;retentionControls=1;}
  check(peakCache<=(mode==='decoded'?150000:0),'cache cap');checkPressure();results.push({layout,cap:policy.maxPartitions,mode,runtimeFrames:oracle.actions.length+1,domFrames,shadowMatches:rt.shadowStatus().matches,retentionControls,reads,transport,peakCache,peakPartial,runtimeMs,receipt:e});
 }
 }
}
await fetch('/report/__NONCE__',{method:'POST',body:JSON.stringify({status:'PASS',pressureMiB,allocationIntegrity:true,results,userAgent:navigator.userAgent,renderer:'Canvas2D',webglAvailable:!!document.createElement('canvas').getContext('webgl')})});
}catch(e){await fetch('/report/__NONCE__',{method:'POST',body:JSON.stringify({status:'FAIL',error:String(e),stack:e.stack,results})})}
