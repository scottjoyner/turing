import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {openIndexedView} from './query.mjs';
import {openCheckpointView} from '../depth-large/query.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(131),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const plane=i=>encode({seq:i,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,i-2],depth:Array(4096).fill(1)});
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
let seed=52031;function rand(n){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)%n;}
function shuffle(a){a=[...a];for(let i=a.length-1;i>0;i--){const j=rand(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
const results=[];
for(const frames of [4,16]){
 const dir=await mkdtemp(join(tmpdir(),'r52c-bench-'));
 try{
  const cfg={dir,key,stream:'r52c-bench-'+frames,moduleBytes,moduleHash},j=await createJournal(cfg),w=await createWorld(moduleBytes,moduleHash);let head=genesis();
  for(let i=1;i<=frames;i++){const f=plane(i),h=await digest(f);head=(await j.append(f,h,head)).head;await w.append(f,h);}
  const cp=await j.exportCheckpoint(head),oracle=w.voxels(),a=await openIndexedView(cfg,cp.bytes,head),b=await openCheckpointView(cfg,cp.bytes,head);
  const query=Array.from({length:96},()=>{const min=[rand(96)-48,rand(96)-48,rand(32)-8],side=[1,2,3,4,6,8,12,16][rand(8)];return {min,max:min.map(x=>x+side)};});
  const fns={auto:q=>a.query(q),scan:q=>a.query({...q,strategy:'scan'}),clip:q=>b.query(q)};
  let rows=0,probes=0,scanProbes=0,counters=0;
  for(const q of query){const expected=oracle.filter(v=>v.slice(0,3).every((x,i)=>x>=q.min[i]&&x<q.max[i])).sort(order);for(const f of Object.values(fns))assert.deepEqual(f(q).voxels,expected);const r=fns.auto(q);rows+=expected.length;probes+=r.metrics.probes;scanProbes+=fns.scan(q).metrics.probes;counters+=r.metrics.countersVisited;}
  const keys=Object.keys(fns),samples=Object.fromEntries(keys.map(k=>[k,[]])),roundOrders=[];let checksum=0;
  function batch(k){let n=0;const t=performance.now();for(let i=0;i<16;i++)for(const q of query)n+=fns[k](q).voxels.length;const elapsed=performance.now()-t;assert.equal(n,rows*16);checksum+=n;return elapsed;}
  for(const k of keys)batch(k);
  for(let i=0;i<7;i++){const order=shuffle(keys);roundOrders.push(order);for(const k of order)samples[k].push(batch(k));}
  const openSamples={indexed:[],clip:[]};
  for(let i=0;i<7;i++)for(const k of shuffle(['indexed','clip'])){const t=performance.now(),v=await (k==='indexed'?openIndexedView:openCheckpointView)(cfg,cp.bytes,head);openSamples[k].push(performance.now()-t);assert.deepEqual(v.summary().state,cp.state);}
  results.push({frames,head,stateHash:cp.state.stateHash,chunks:cp.state.chunks,occupied:cp.state.occupied,queries:query.length,rows,probes,scanProbes,counters,indexBytes:a.summary().indexBytes,roundOrders,samples,medianMs:Object.fromEntries(keys.map(k=>[k,median(samples[k])])),openSamples,openMedianMs:Object.fromEntries(Object.keys(openSamples).map(k=>[k,median(openSamples[k])])),checksum});
 }finally{await rm(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({domain:'turing/indexed-query-benchmark/v1',node:process.version,platform:process.platform,arch:process.arch,moduleHash,results},null,2));
