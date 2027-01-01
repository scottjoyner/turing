// Dense synthetic geometry; tests accounted decoded typed arrays, not process RSS.
import assert from 'node:assert/strict';
import {encodeMesh,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
import {stagePartitions,LIMITS} from '../../../web/spatial-partitions.js';
const tag=x=>x.repeat(64), enc=new TextEncoder();
const payload=m=>m.vertices.byteLength+m.triangles.byteLength+m.faceRows.byteLength;
async function fixture(n){
 const data={},parts=[],sizes={};
 for(const x of [0,1,3,4,7,8]){
  const id='r'+x,side=n+1,v=new Int16Array(side*side*3),t=new Uint32Array(n*n*6),f=new Int16Array(n*n*4);
  for(let z=0;z<side;z++)for(let y=0;y<side;y++){const k=(z*side+y)*3;v.set([x,1000+y,1000+z],k);}
  let i=0;
  for(let z=0;z<n;z++)for(let y=0;y<n;y++){
   const a=z*side+y,b=a+side,c=b+1,d=a+1;
   t.set([a,b,c,a,c,d],i*6);f.set([x,1000+y,1000+z,0],i*4);i++;
  }
  const mesh={vertices:v,triangles:t,faceRows:f,selection:{seq:2,tag:tag('1')},frame:{seq:1,tag:tag('2')},head:{seq:1,tag:tag('3')},stateHash:tag('4'),objectDigest:tag('5'),cell:.125};
  const a=await encodeMesh(mesh,{min:[x,0,0],max:[x+1,2176,2176]});
  data[id]=a.bytes;parts.push({id,bytes:a.bytes.length,pin:a.pin});sizes[id]=payload(mesh);
 }
 const catalog=await sha(enc.encode(JSON.stringify({version:2,partitions:parts}))),source=await sha(enc.encode('turing/spatial-source/v1\0'+JSON.stringify(parts[0].pin.receipt)));
 return {m:{version:2,id:catalog,partitions:parts},data,sizes,binding:{catalog,source,anchorDigest:tag('6'),revision:tag('7'),kernel:tag('8')}};
}
function reader(data){let reads=0,bytes=0;return {get:async id=>{reads++;bytes+=data[id].length;return data[id];},counts:()=>({reads,bytes})};}
function parity(a,b){assert.deepEqual(a.frame,b.frame);assert.deepEqual(a.state.partitions.resident,b.state.partitions.resident);assert.equal(a.state.digest,b.state.digest);}
function invariant(s){const p=s.partitions;assert.ok(p.stagingDecodedBytes<=p.stagingUpperBound&&p.stagingUpperBound<=p.maxStagingBytes);assert.ok(p.retainedDecodedBytes+p.retainedCacheBytes<=p.maxStagingBytes);}
const profiles=[];
for(const n of [125,126]){
 const {m,data,sizes,binding}=await fixture(n),q=reader(data),base=reader(data);
 const a=createSpatialRuntime(),b=createSpatialRuntime(),policy={maxPartitions:2,maxStagingBytes:LIMITS.staging};
 let x=await a.openStream(m,base.get,policy,m.id),y=await b.openStream(m,q.get,policy,m.id,{binding,budget:LIMITS.bytes});
 parity(x,y);invariant(y.state);
 let frames=1,peak=y.state.partitions.stagingUpperBound;
 for(let i=0;i<8;i++){x=await a.navigateStreamed('right');y=await b.navigateStreamed('right',binding);parity(x,y);invariant(y.state);peak=Math.max(peak,y.state.partitions.stagingUpperBound);frames++;}
 const old=b.state(),oldFrame=b.draw(),counts=q.counts();
 const selected=['r0','r1'],oldIds=old.partitions.resident,cache=old.partitions.retainedCacheIds;
 assert.deepEqual(oldIds,['r7','r8']);assert.deepEqual(cache,['r3','r4']);
 const entry=id=>m.partitions.find(e=>e.id===id);
 const bound=old.partitions.retainedDecodedBytes+old.partitions.retainedCacheBytes+2*selected.reduce((s,id)=>s+entry(id).bytes,0);
 assert.ok(Math.abs(bound-LIMITS.staging)<100000);
 let reset;
 x=await a.navigateStreamed('reset');
 if(bound>LIMITS.staging){
  await assert.rejects(b.navigateStreamed('reset',binding),/staging decoded budget/);
  assert.deepEqual(b.state(),old);assert.deepEqual(b.draw(),oldFrame);assert.deepEqual(q.counts(),counts);
  reset='REFUSED_AT_6MB';
 }else{
  y=await b.navigateStreamed('reset',binding);parity(x,y);invariant(y.state);assert.equal(y.state.partitions.stagingUpperBound,bound);peak=Math.max(peak,bound);frames++;
  reset='ACCEPTED_AT_6MB';
 }
 // Independent exact one-byte preflight boundary using the same pinned old geometry and cache byte accounting.
 const oldStage=await stagePartitions(m,oldIds,async id=>data[id],undefined,m.id);
 const cacheBytes=cache.reduce((s,id)=>s+sizes[id],0);
 let reads=0;const fetch=async id=>{reads++;return data[id];};
 const permitted=Math.min(bound,LIMITS.staging);
 if(bound<=LIMITS.staging){
  await assert.rejects(stagePartitions(m,selected,fetch,oldStage,m.id,{priorCacheBytes:cacheBytes,maxStagingBytes:bound-1}),/staging decoded budget/);assert.equal(reads,0);
  const exact=await stagePartitions(m,selected,fetch,oldStage,m.id,{priorCacheBytes:cacheBytes,maxStagingBytes:bound});
  assert.equal(exact.metrics.stagingUpperBound,bound);assert.equal(reads,2);
 }else{
  await assert.rejects(stagePartitions(m,selected,fetch,oldStage,m.id,{priorCacheBytes:cacheBytes,maxStagingBytes:permitted}),/staging decoded budget/);assert.equal(reads,0);
 }
 profiles.push({n,facesPerAsset:n*n,decodedPerAsset:sizes.r0,encodedPerAsset:entry('r0').bytes,oldIds,cache,oldResidentBytes:old.partitions.retainedDecodedBytes,cacheBytes,resetUpperBound:bound,reset,frames,peak,readerAtReset:counts,readerAfterReset:q.counts(),baselineReads:base.counts(),exactOneByteBoundary:bound<=LIMITS.staging,productionAdmission:false});
}
console.log(JSON.stringify({status:'PASS',scope:'dense-synthetic-accounted-decoded-array-bound',node:process.version,ceiling:LIMITS.staging,profiles},null,2));
