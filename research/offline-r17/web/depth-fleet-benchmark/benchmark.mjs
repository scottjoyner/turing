import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir,hostname,arch,platform} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../depth-large-store/store.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {openAdaptiveView} from '../depth-adaptive-query/selector.mjs';
import {chooseCut,openPolicyView} from './policy.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const ROUNDS=7,REPEAT=16,OPEN_ROUNDS=7;
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(129),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const now=()=>process.hrtime.bigint(),elapsed=t=>Number(now()-t);
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const stats=a=>({samples:a,medianNs:median(a),minNs:Math.min(...a),maxNs:Math.max(...a)});
function rng(seed){return n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};}
function shuffle(a,r){a=[...a];for(let i=a.length-1;i>0;i--){const j=r(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function workload(seed){const r=rng(seed),out=[];for(const side of [1,2,3,4,6,8,12,16])for(let i=0;i<12;i++){
 const min=i%3===0?[80+r(16),80+r(16),40+r(16)]:[r(72)-36,r(72)-36,r(20)-2];
 out.push({min,max:min.map(v=>v+side),volume:side**3});
 }return shuffle(out,r);}
const plane=i=>encode({seq:i,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,i-2],depth:Array(4096).fill(1)});
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
async function hashes(d){return Promise.all((await readdir(d)).sort().map(async n=>[n,await digest(await readFile(join(d,n)))]));}
let sink=0;
function timed(fn,regions,repeat){const t=now();for(let n=0;n<repeat;n++)for(const b of regions){const v=fn(b);sink=(sink+v.voxels.length+(v.voxels[0]?.[3]??0))>>>0;}return elapsed(t);}
async function run(root,frames){
 const dir=join(root,'j'+frames),checkpointDir=join(root,'c'+frames);await mkdir(dir,{mode:0o700});await mkdir(checkpointDir,{mode:0o700});
 const journal={dir,key,stream:'r52b-'+frames,moduleBytes,moduleHash,maxChunks:128},store=await createStore({journal,dir:checkpointDir}),w=await createWorld(moduleBytes,moduleHash);
 let head=genesis();await store.materialize(head);
 for(let i=1;i<=frames;i++){const b=plane(i),d=await digest(b);head=(await store.append(b,d,head)).head;await w.append(b,d);}
 const expected=w.snapshot(),rows=w.voxels(),cfg={journal,checkpointDir,head};
 const before=[await hashes(dir),await hashes(checkpointDir)];
 const forced=await openPolicyView(cfg),raw=await store.view(head),a52=await openAdaptiveView(cfg);
 assert.deepEqual(forced.summary().state,expected);assert.deepEqual(raw.snapshot(),expected);
 const train=workload(520200+frames),hold=workload(520900+frames),r=rng(521000+frames);
 const methods={point:b=>forced.query(b,'point'),clip:b=>forced.query(b,'clip')};
 let comparisons=0;
 for(const b of [...train,...hold]){
  const oracle=rows.filter(p=>p.slice(0,3).every((v,i)=>v>=b.min[i]&&v<b.max[i])).sort(order);
  for(const fn of [methods.point,methods.clip,b=>a52.query(b),b=>raw.query(b)])assert.deepEqual(fn(b).voxels,oracle);
  comparisons+=oracle.length;
 }
 for(let i=0;i<3;i++)for(const m of shuffle(Object.keys(methods),r))timed(methods[m],train,4);
 const samples=[];
 for(const b of train){
  const times={point:[],clip:[]};for(let i=0;i<5;i++)for(const m of shuffle(Object.keys(methods),r))times[m].push(timed(methods[m],[b],REPEAT)/REPEAT);
  samples.push({volume:b.volume,pointNs:median(times.point),clipNs:median(times.clip)});
 }
 const calibration=chooseCut(samples),candidate=await openPolicyView({...cfg,cut:calibration.cut});
 const fn={...methods,adaptive:b=>candidate.query(b),r52a:b=>a52.query(b),rawClip:b=>raw.query(b)};
 for(const b of hold){const q=candidate.query(b),ref=raw.query(b);assert.deepEqual(q.voxels,ref.voxels);assert.deepEqual(q.head,head);assert.equal(q.stateHash,expected.stateHash);}
 for(let i=0;i<3;i++)for(const m of shuffle(Object.keys(fn),r))timed(fn[m],hold,4);
 const query={};for(const m of Object.keys(fn))query[m]=[];
 const orderLog=[];
 for(let i=0;i<ROUNDS;i++){const sequence=shuffle(Object.keys(fn),r),batch=shuffle(hold,r);orderLog.push(sequence);for(const m of sequence)query[m].push(timed(fn[m],batch,REPEAT));}
 const queryStats=Object.fromEntries(Object.entries(query).map(([k,v])=>[k,stats(v)]));
 // Compare independent full journal replay to authenticated checkpoint-view open.
 // OS cache is not flushed. Both return an exact verified state, but only the
 // checkpoint view is directly queryable in this comparison.
 const open={checkpoint:[],replay:[]},openOrder=[];
 for(let i=0;i<OPEN_ROUNDS;i++){const sequence=shuffle(['checkpoint','replay'],r);openOrder.push(sequence);for(const m of sequence){
  const t=now();const s=m==='checkpoint'?(await store.view(head)).snapshot():(await (await createJournal(journal)).recover(head)).state;
  open[m].push(elapsed(t));assert.deepEqual(s,expected);
 }}
 const openStats=Object.fromEntries(Object.entries(open).map(([k,v])=>[k,stats(v)]));
 const bestFixed=Math.min(queryStats.point.medianNs,queryStats.clip.medianNs,queryStats.rawClip.medianNs);
 const improvement=1-queryStats.adaptive.medianNs/bestFixed;
 const selected=calibration.cut>0&&improvement>=.10?'candidate-for-repeat':'retain-clip';
 assert.deepEqual([await hashes(dir),await hashes(checkpointDir)],before);
 return {frames,head,stateHash:expected.stateHash,chunks:expected.chunks,voxels:expected.occupied,trainQueries:train.length,holdoutQueries:hold.length,oracleComparisons:comparisons,calibration,calibrationSamples:samples,query:{rounds:ROUNDS,repetitions:REPEAT,queriesPerRound:hold.length,order:orderLog,stats:queryStats,adaptiveVsBestFixed:improvement,decision:selected},open:{rounds:OPEN_ROUNDS,order:openOrder,stats:openStats,checkpointReplayRatio:openStats.checkpoint.medianNs/openStats.replay.medianNs},sourceUnchanged:true};
}
const root=await mkdtemp(join(tmpdir(),'turing-r52b-'));
try{
 const results=[];for(const frames of [4,16])results.push(await run(root,frames));
 console.log(JSON.stringify({schema:'turing/fleet-spatial-qualification/v1',status:'PASS',productionAdmission:'HOLD',scope:'synthetic-local-CPU-WASM',host:hostname(),platform:platform(),arch:arch(),node:process.version,moduleHash,results,sink},null,2));
}finally{await rm(root,{recursive:true,force:true});}
