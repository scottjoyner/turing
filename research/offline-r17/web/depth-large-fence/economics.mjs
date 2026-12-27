import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {mkdtemp,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as lazy from './fence.mjs';
import * as eager from './eager-baseline.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {openHybrid} from '../depth-large-hybrid/hybrid.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const N=16,root=await mkdtemp(join(tmpdir(),'r55-econ-')),samples={};
const full={min:[-2176,-2176,-2176],max:[2176,2176,2176]},selective={min:[-32,-32,0],max:[32,32,16]},local={min:[-128,-128,-128],max:[128,128,128]};
function record(k,ms){(samples[k]??=[]).push(ms);}
async function measure(k,fn){const t=performance.now(),r=await fn();record(k,performance.now()-t);return r;}
function summary(a){const v=[...a].sort((a,b)=>a-b),q=p=>v[Math.ceil(p*v.length)-1];return {n:v.length,p50:q(.5),p95:q(.95),min:v[0],max:v.at(-1)};}
const memory=()=>{const {rss,heapUsed,arrayBuffers}=process.memoryUsage();return {rss,heapUsed,arrayBuffers};};
try{
 const parts=[];
 for(let i=0;i<2;i++){
  const id=String(i),j=join(root,id+'j'),c=join(root,id+'c'),g=join(root,id+'g');for(const p of [j,c,g])await mkdir(p,{mode:0o700});
  const config={journal:{dir:j,key:await key(121+2*i),stream:'econ-j'+id,moduleBytes,moduleHash},checkpointDir:c,control:{dir:g,key:await key(122+2*i),stream:'econ-g'+id},minimumHead:genesis(),minimumGeneration:genesis()};
  const handle=await lazy.openFencedStore({...config,initialize:true});let h=genesis();
  for(let seq=1;seq<=16;seq++){const f=encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,seq-2],depth:Array(4096).fill(1)});h=(await handle.append(f,await digest(f),h)).head;}
  parts.push({id,config:{...config,minimumHead:h,minimumGeneration:handle.generation()},head:h,generation:handle.generation()});
 }
 const k=await key(130),stream='econ-catalog',vector=await lazy.sealPartitionVector({key:k,stream,cell:1,partitions:parts.map((p,i)=>({id:p.id,stream:p.config.journal.stream,moduleHash,tile:[i,0,0],head:p.head,generation:p.generation}))});
 async function openAll(api){const bindings=[];for(const p of parts)bindings.push({id:p.id,handle:await api.openFencedStore(p.config)});return bindings;}
 const query=(api,bindings,region)=>api.reducePartitions({key:k,stream,vector,expectedHead:vector.head,bindings,region});
 const expect=(r,n)=>assert.deepEqual([r.occupied,r.observations,r.verifiedPartitions],[n,n,2]);
 // Alternate order to reduce systematic warm-up bias. Opening handles is excluded.
 for(let i=0;i<N;i++)for(const [label,api] of i%2?[['lazy',lazy],['eager',eager]]:[['eager',eager],['lazy',lazy]]){
  const cold=await openAll(api);expect(await measure(label+'SelectiveCold',()=>query(api,cold,selective)),65536);
  expect(await measure(label+'SelectiveWarm',()=>query(api,cold,selective)),65536);
  const both=await openAll(api);expect(await measure(label+'FullCold',()=>query(api,both,full)),131072);
  expect(await measure(label+'FullWarm',()=>query(api,both,full)),131072);
 }
 const p=parts[0],store=await createStore({journal:p.config.journal,dir:p.config.checkpointDir}),cp=await store.checkpoint(p.head);
 for(let i=0;i<N;i++){
  await measure('checkpointAuthenticate',()=>store.checkpoint(p.head));
  const engine=await measure('hybridAuthenticateAndBuild',()=>openHybrid(p.config.journal,cp.bytes,p.head));
  assert.equal((await measure('hybridNumericalOnly',()=>engine.reduce(local))).observations,65536);
 }
 // GC snapshots are process-wide retained memory indicators, not isolated heap costs.
 if(global.gc)global.gc();const before=memory(),held=await openAll(lazy);
 expect(await query(lazy,held,selective),65536);if(global.gc)global.gc();const afterSelective=memory();
 expect(await query(lazy,held,full),131072);if(global.gc)global.gc();const afterFull=memory();
 console.log(JSON.stringify({node:process.version,moduleHash,iterations:N,frames:32,observations:131072,latencyMs:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,summary(v)])),rawSamplesMs:samples,memory:{before,afterSelective,afterFull,logicalSelectivePayload:1009236,logicalFullPayload:2018472}},null,2));
}finally{await rm(root,{recursive:true,force:true});}
