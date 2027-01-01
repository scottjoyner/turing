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
try{
const wasm=await bytes('/bitmask.wasm');
for(const layout of ['xy','xz']){
 const dir='/layouts/'+layout+'/',m=await json(dir+'manifest.json'),cfg=await json(dir+'fixture-config.json'),oracle=await json(dir+'oracle.json'),pin=cfg.binding.catalog;
 check(await sha(await bytes(dir+'oracle.json'))===cfg.oracleHash,'oracle pin');
 check(await sha(await bytes(dir+'manifest.json'))===cfg.manifestFileHash,'manifest file pin');
 const data=new Map();for(const p of m.partitions)data.set(p.id,await bytes(dir+p.id+'.bin'));
 const read=async(id,n)=>{const b=data.get(id);check(b&&b.length===n,'read bounds');return b.slice()};
 for(let pi=0;pi<4;pi++){
  const policy=oracle.policies[pi],shadow=await createBloodShadow(wasm,cfg.binding.kernel),rt=createSpatialRuntime({shadowSelect:shadow});
  let r=await rt.openStream(m,read,policy,pin);
  for(let i=0;i<oracle.frames[pi].length;i++){
   if(i)r=await rt.navigateStreamed(oracle.actions[i-1]);
   const o=oracle.frames[pi][i];eq(state(r.state),o.state,'runtime state '+layout+':'+pi+':'+i);
   const f=await hashFrame(r.frame);for(const k of Object.keys(f))eq(f[k],o[k],'runtime '+k);
  }
  const e=await rt.shadowEvidence();check(e.payload.records.length===oracle.frames[pi].length&&e.payload.dropped===0,'observation count');
  check(e.payload.records.every(x=>x.comparison==='match'&&x.outcome==='committed'),'Blood comparison');
  check(await sha(new TextEncoder().encode(JSON.stringify(e.payload)))===e.sha256,'observation digest');
  // Real existing top-level UI controls, separate from advisory runtime.
  const dt=new DataTransfer();for(const [id,b] of data)dt.items.add(new File([b],id+'.bin'));
  document.querySelector('#partition-files').files=dt.files;
  document.querySelector('#partition-manifest').value=JSON.stringify(m);
  document.querySelector('#manifest-pin').value=pin;
  document.querySelector('#stream-cap').value=String(policy.maxPartitions);
  const prior=status.textContent.startsWith('{')?domState().revision:0;
  button.click();await wait(()=>!button.disabled&&status.textContent.startsWith('{')&&domState().revision===prior+1);
  for(let i=0;i<oracle.frames[pi].length;i++){
   if(i){const rev=domState().revision;document.querySelector('[data-action="'+oracle.actions[i-1]+'"]').click();await wait(()=>status.textContent.startsWith('{')&&domState().revision===rev+1)}
   const o=oracle.frames[pi][i];const d=domState();eq(d.camera,o.state.camera,'DOM camera');eq(d.partitions.resident,o.state.partitions.resident,'DOM residency');eq(d.triangles,o.state.triangles,'DOM triangles');eq(await domHash(),o.pixels,'DOM canvas pixels');
  }
  const before=domState(),beforeHash=await domHash();document.querySelector('#manifest-pin').value='0'.repeat(64);button.click();
  await wait(()=>!button.disabled&&status.textContent.includes('Retained state:'));
  eq(JSON.parse(status.textContent.split('Retained state: ')[1]),before,'bad pin retained state');eq(await domHash(),beforeHash,'bad pin canvas');
  document.querySelector('#manifest-pin').value=pin;
  // Restore the prior DOM state text for next loop via valid open.
  button.click();await wait(()=>!button.disabled&&status.textContent.startsWith('{')&&domState().revision===before.revision+1);
  results.push({layout,cap:policy.maxPartitions,runtimeFrames:oracle.frames[pi].length,domFrames:oracle.frames[pi].length,shadowMatches:rt.shadowStatus().matches,retentionControls:1,receipt:e});
 }
}
await fetch('/report',{method:'POST',body:JSON.stringify({status:'PASS',results,userAgent:navigator.userAgent,renderer:'Canvas2D',webglAvailable:!!document.createElement('canvas').getContext('webgl')})});
}catch(e){await fetch('/report',{method:'POST',body:JSON.stringify({status:'FAIL',error:String(e),stack:e.stack,results})})}
