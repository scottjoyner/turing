import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {createDirectionalConfidence} from '../../../web/directional-confidence.js';
import {createReadAhead} from '../../../web/spatial-read-ahead.js';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
import {createBloodShadow} from '../../../web/blood-residency-shadow.js';
import {selectResident,prepareSpatialGraphCatalog} from '../../../web/spatial-partitions.js';
import {initial,move} from '../../offline-r17/web/selected-navigation/perspective.mjs';
const fixture=process.env.TURING_028_FIXTURE,output=process.env.TURING_028_OUTPUT,wasmPath=process.env.BLOOD_WASM;
if(!fixture||!output||!wasmPath)throw Error('TURING_028_FIXTURE, TURING_028_OUTPUT, BLOOD_WASM required');
const read=n=>readFile(fixture+'/'+n),sha=b=>createHash('sha256').update(b).digest('hex');
const raw=await read('retrieved.json'),m=JSON.parse(raw),cfg=JSON.parse(await read('fixture-config.json')),original=JSON.parse(await read('oracle.json'));
const binding=cfg.binding,wasm=new Uint8Array(await readFile(wasmPath));
assert.equal(sha(raw),cfg.manifestFileHash);assert.equal(sha(await read('oracle.json')),cfg.oracleHash);assert.equal(sha(wasm),binding.kernel);
const graph=await prepareSpatialGraphCatalog(m,binding.catalog,binding.source);assert.equal(sha(graph.bytes),cfg.manifestFileHash);
const blobs=new Map(await Promise.all(m.partitions.map(async e=>[e.id,new Uint8Array(await read(e.id+'.bin'))])));
const immediate=async(id,n)=>{const b=blobs.get(id);assert.equal(b.length,n);return b.slice()};
const policies=[1].map(maxPartitions=>({maxPartitions,maxBytes:1500000}));
const choices=['left','right','forward','back','turn-left','turn-right','reset'];
let seed=0x6d7a20e3;function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0}
const mixed=[];while(mixed.length<38){const a=choices[random()%choices.length],run=1+random()%5;for(let j=0;j<run&&mixed.length<38;j++)mixed.push(a)}
let lure=null;
for(const dir of ['left','right']){let c=initial(),path=[];for(let i=0;i<7;i++){
 c=move(c,dir);path.push(dir);
 if(selectResident(m,c,policies[0]).join()!==selectResident(m,move(c,dir),policies[0]).join()&&
    path.every((_,j)=>selectResident(m,{x:(j+1)*(dir==='left'?-1:1),y:0,z:0,yaw:0},policies[0]).join()===selectResident(m,initial(),policies[0]).join())){lure=[...path,'reset'];break}
}if(lure)break}
assert(lure,'boundary lure');
const reversal=[];while(reversal.length<38)reversal.push(...lure);reversal.length=38;
// Tuning cases are prior023 trajectories; separate fixed holdouts use new seeds and action patterns.
const training=process.argv.includes('--training');
function mixedTrace(seed){let x=seed>>>0;const rnd=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0};const a=[];while(a.length<38){const v=choices[rnd()%choices.length],n=1+rnd()%6;for(let j=0;j<n&&a.length<38;j++)a.push(v)}return a}
const repeat=pattern=>Array.from({length:38},(_,i)=>pattern[i%pattern.length]);
const traces=training?[{name:'sweep',actions:original.actions},{name:'mixed',actions:mixed},{name:'reversal',actions:reversal}]:[
 {name:'holdout-a',actions:mixedTrace(0x472a8b61)},
 {name:'holdout-b',actions:mixedTrace(0x1f9cb732)},
 {name:'turnback',actions:repeat(['left','left','left','right','right','turn-left','reset','right','left','reset'])},
 {name:'long-run',actions:repeat(['left','left','left','left','left','left','left','right','right','right','right','right','right','right','reset'])}
];
assert(traces.every(t=>t.actions.length===38));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function frame(r){const s=structuredClone(r.state);delete s.partitions.transportReadBytes;return {state:s,pixels:sha(r.frame.pixels),depth:sha(new Uint8Array(r.frame.depth.buffer)),faces:sha(new Uint8Array(r.frame.faces.buffer))}}
const oracles={};
for(const trace of traces){oracles[trace.name]=[];for(const [pi,policy] of policies.entries()){
 const rt=createSpatialRuntime(),frames=[frame(await rt.openStream(m,immediate,policy,m.id))];
 for(const a of trace.actions)frames.push(frame(await rt.navigateStreamed(a)));
 if(trace.name==='sweep')for(const [i,x] of frames.entries()){const y=structuredClone(original.frames[pi][i]);delete y.state.partitions.transportReadBytes;assert.deepEqual(x,y)}
 oracles[trace.name].push(frames);
}}
const oracle={schema:'turing.stress-oracle.v1',traces,policies,frames:oracles,fixture:cfg.manifestFileHash};
const prefix=training?'training':'holdout';
await writeFile(output+'/'+prefix+'-oracle.json',JSON.stringify(oracle)+'\n');
const reverse=process.argv.includes('--reverse'),rows=[],evidence=[];
for(const trace of reverse?[...traces].reverse():traces)for(const [pi,policy] of policies.entries())for(const budget of [100000])for(const mode of reverse?['confidence','predict','demand']:['demand','predict','confidence']){
 let physical=0,bytes=0;
 const delayed=async(id,n)=>{physical++;bytes+=n;await pause((trace.name==='long-run'?9:3)+(Number(id.slice(1))%3));return immediate(id,n)};
 const cache=await createReadAhead(m,binding,budget,delayed,{predict:mode!=='demand'});
 const rt=createSpatialRuntime({shadowSelect:await createBloodShadow(wasm,binding.kernel)});
 const consume=(id,n)=>cache.read(id,n,binding),gate=createDirectionalConfidence(2);
 let t=performance.now(),r=await rt.openStream(m,consume,policy,m.id),coldMs=performance.now()-t;
 assert.deepEqual(frame(r),oracles[trace.name][pi][0]);gate.observe(r.state,'reset');const frames=[];
 for(const [i,action] of trace.actions.entries()){
  await pause(trace.name==='long-run'?12:2);const before=cache.metrics(),start=performance.now();r=await rt.navigateStreamed(action);
  const work=performance.now()-start,st=performance.now(),allowed=mode!=='confidence'||gate.observe(r.state,action),suggested=allowed&&cache.suggest(r.state.camera,policy,action,binding),suggestMs=performance.now()-st;
  assert.deepEqual(frame(r),oracles[trace.name][pi][i+1]);
  const after=cache.metrics();assert(after.held+after.reserved<=budget&&after.peak<=budget);
  frames.push({i,workMs:work,suggestMs,suggested,demandReads:after.demandReads-before.demandReads,joined:after.joinedPrefetchHits-before.joinedPrefetchHits});
 }
 await cache.drain();const z=cache.metrics(),ev=await rt.shadowEvidence();
 assert.equal(ev.payload.records.length,39);assert.equal(ev.payload.dropped,0);assert(ev.payload.records.every(x=>x.outcome==='committed'&&x.comparison==='match'&&x.moduleDigest===binding.kernel));
 assert.equal(z.reads,physical);assert.equal(z.transport,bytes);assert.equal(z.transport,z.demandBytes+z.prefetchBytes);assert.equal(z.prefetchHits,z.readyPrefetchHits+z.joinedPrefetchHits);
 assert.equal(z.prefetchBytes,z.usefulPrefetchBytes+z.unusedPrefetchHeldBytes+z.unusedPrefetchEvictedBytes);assert.equal(z.prefetchReads,z.prefetchHits+z.unusedPrefetched+z.unusedPrefetchEvictions);assert.equal(z.prefetchErrors,0);assert.equal(z.reserved,0);
 if(policy.maxPartitions===8)assert.equal(z.prefetchReads,0);
 rows.push({trace:trace.name,policy:policy.maxPartitions,budget,mode,coldMs,frames:39,workMs:frames.reduce((n,r)=>n+r.workMs,0),suggestMs:frames.reduce((n,r)=>n+r.suggestMs,0),deadlineMisses:frames.filter(r=>r.workMs>1000/60).length,retention:z,confidence:gate.metrics(),observation:ev.sha256,frameCosts:frames});
 evidence.push(ev);cache.close();
}
const out={status:'PASS',reverse,frames:rows.length*39,rows,evidence,fixture:cfg.manifestFileHash,oracleSha256:sha(await readFile(output+'/'+prefix+'-oracle.json')),scope:'Node; preloaded raw bytes; synthetic 3-5ms reader delay and 2ms think-time; long-run 9-11ms reader delay and 12ms think-time; no real network or browser performance claim'};
await writeFile(output+'/'+prefix+(reverse?'-reverse.json':'-first.json'),JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify({status:out.status,frames:out.frames,arms:rows.length,lure,mixed,unused:rows.reduce((n,r)=>n+r.retention.unusedPrefetched+r.retention.unusedPrefetchEvictions,0),prefetch:rows.reduce((n,r)=>n+r.retention.prefetchReads,0)}));
