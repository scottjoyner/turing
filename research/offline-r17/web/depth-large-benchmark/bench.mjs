import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {openFencedStore} from '../depth-large-fence/fence.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {openHybrid} from '../depth-large-hybrid/hybrid.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [jk,ck]=await Promise.all([key(57),key(58)]);
const full={min:[-128,-128,-128],max:[128,128,128]};
const frame=seq=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,seq-2],depth:Array(4096).fill(1)});
const result=r=>[r.occupied,r.observations];
const oracle=(rows,q)=>{let occupied=0,observations=0;for(const r of rows)if(r.slice(0,3).every((x,i)=>x>=q.min[i]&&x<q.max[i])){occupied++;observations+=r[3];}return [occupied,observations];};
// Direct binary scan over an already authenticated immutable checkpoint.
// Authentication outside this function is deliberately timed separately.
function direct(bytes,q){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let occupied=0,observations=0,reads=0;
 for(let i=0;i<v.getUint32(12,true);i++){
  const off=84+i*2052,id=v.getUint32(off,true),o=[((id&31)-16)*8,(((id>>5)&31)-16)*8,((id>>10)-16)*8];
  const l=o.map((x,k)=>Math.max(0,q.min[k]-x)),h=o.map((x,k)=>Math.min(8,q.max[k]-x));if(l.some((x,k)=>x>=h[k]))continue;
  for(let z=l[2];z<h[2];z++)for(let y=l[1];y<h[1];y++)for(let x=l[0];x<h[0];x++){const n=v.getUint32(off+4+4*(64*z+8*y+x),true);reads++;if(n){occupied++;observations+=n;}}
 }
 return {occupied,observations,reads};
}
function stats(a){const s=[...a].sort((x,y)=>x-y);return {n:s.length,medianMs:s[Math.floor(s.length/2)],p95Ms:s[Math.ceil(s.length*.95)-1],minMs:s[0],maxMs:s.at(-1)};}
const times={};async function measure(label,fn){const start=performance.now(),out=await fn();(times[label]??=[]).push(performance.now()-start);return out;}
const mem=()=>{const {rss,heapUsed,arrayBuffers,external}=process.memoryUsage();return {rss,heapUsed,arrayBuffers,external};};
const root=await mkdtemp(join(tmpdir(),'r55-econ-'));
try{
 for(const n of ['journal','checkpoint','control'])await mkdir(join(root,n),{mode:0o700});
 const journal={dir:join(root,'journal'),key:jk,stream:'r55-journal',moduleBytes,moduleHash},config={journal,checkpointDir:join(root,'checkpoint'),control:{dir:join(root,'control'),key:ck,stream:'r55-control'},minimumHead:genesis(),minimumGeneration:genesis()};
 const f=await openFencedStore({...config,initialize:true}),g=f.generation(),w=await createWorld(moduleBytes,moduleHash);let h=genesis();
 for(let i=1;i<=16;i++){const b=frame(i),hash=await digest(b);h=(await f.append(b,hash,h)).head;await w.append(b,hash);}
 const rows=w.voxels();assert.equal(rows.length,65536);const store=await createStore({journal,dir:config.checkpointDir}),cp=await store.checkpoint(h);
 let seed=5501;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 const queries=[];for(let i=0;i<16;i++){const min=[rand(64)-32,rand(64)-32,rand(16)],max=min.map(x=>x+1);queries.push({kind:'point',min,max});}
 for(let i=0;i<16;i++){const min=[rand(64)-32,rand(64)-32,rand(16)],max=min.map(x=>x+1+rand(24));queries.push({kind:'region',min,max});}
 for(let i=0;i<16;i++)queries.push({kind:'full',...full});
 const answers=queries.map(q=>oracle(rows,q));
 const samples={beforeCache:mem()};let engine=await openHybrid(journal,cp.bytes,h);samples.afterCache=mem();
 // Warm up synchronous kernels before collecting timed samples.
 for(let i=0;i<4;i++)for(const q of queries){direct(cp.bytes,q);engine.reduce(q);}
 const count={point:{direct:0,hybrid:0},region:{direct:0,hybrid:0},full:{direct:0,hybrid:0}};
 let comparisons=0;for(let round=0;round<5;round++)for(const [i,q] of queries.entries()){
  const a=direct(cp.bytes,q),b=engine.reduce(q);assert.deepEqual(result(a),answers[i]);assert.deepEqual(result(b),answers[i]);comparisons+=2;
  if(round===0){count[q.kind].direct+=a.reads;count[q.kind].hybrid+=b.metrics.rawCounterReads+b.metrics.prefixReads;}
  // Batch 20 identical evaluations to reduce timer noise; retain per-query average.
  for(const [name,fn] of (round%2?[['hybrid',()=>engine.reduce(q)],['direct',()=>direct(cp.bytes,q)]]:[['direct',()=>direct(cp.bytes,q)],['hybrid',()=>engine.reduce(q)]])){
   const start=performance.now();let out;for(let j=0;j<20;j++)out=fn();(times[name+'.'+q.kind]??=[]).push((performance.now()-start)/20);assert.deepEqual(result(out),answers[i]);
  }
 }
 // Cold authenticated cache opens and checkpoint loads, distinct phases.
 for(let i=0;i<9;i++){const c=await measure('checkpointLoad',()=>store.checkpoint(h));assert.equal(c.state.stateHash,cp.state.stateHash);engine=await measure('hybridOpen',()=>openHybrid(journal,c.bytes,h));assert.deepEqual(result(engine.reduce(full)),[65536,65536]);}
 // Cold fenced request includes new cache build and all lock/authentication work.
 for(let i=0;i<5;i++){const fresh=await openFencedStore({...config,minimumHead:h,minimumGeneration:g});const r=await measure('fencedCold',()=>fresh.reduceRegion(full,h,g));assert.equal(r.cacheHit,false);assert.deepEqual(result(r),[65536,65536]);}
 const first=await f.reduceRegion(full,h,g);assert.equal(first.cacheHit,false);
 for(let round=0;round<2;round++)for(const [i,q] of queries.entries()){
  const r=await measure('fencedWarm.'+q.kind,()=>f.reduceRegion(q,h,g));assert.equal(r.cacheHit,true);assert.deepEqual(result(r),answers[i]);comparisons++;
 }
 samples.afterTrials=mem();
 console.log(JSON.stringify({version:1,node:process.version,moduleHash,frames:16,chunks:cp.state.chunks,occupied:rows.length,seed:5501,queries:queries.length,comparisons,answerDigest:createHash('sha256').update(JSON.stringify(answers)).digest('hex'),cachePayloadBytes:engine.summary().cacheBytes,counts:count,timings:Object.fromEntries(Object.entries(times).map(([k,v])=>[k,stats(v)])),memorySamples:samples},null,2));
}finally{await rm(root,{recursive:true,force:true});}
