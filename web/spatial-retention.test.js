import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {encodeMesh,sha} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime} from './spatial-runtime.js';
const tag=x=>x.repeat(64),enc=new TextEncoder();
async function sample(){
 const entries=[],data={};
 for(const [id,x] of [['a',0],['b',2],['c',4]]){
  const a=await encodeMesh({selection:{seq:2,tag:tag('1')},frame:{seq:1,tag:tag('2')},head:{seq:1,tag:tag('3')},stateHash:tag('4'),objectDigest:tag('5'),cell:.125,vertices:Int16Array.of(x,0,3,x,1,3,x+1,1,3,x+1,0,3),triangles:Uint32Array.of(0,1,2,0,2,3),faceRows:Int16Array.of(x,0,3,4)},{min:[x,0,2],max:[x+1,2,5]});
  entries.push({id,bytes:a.bytes.length,pin:a.pin});data[id]=a.bytes;
 }
 const catalog=await sha(enc.encode(JSON.stringify({version:2,partitions:entries}))),source=await sha(enc.encode('turing/spatial-source/v1\0'+JSON.stringify(entries[0].pin.receipt)));
 const binding={catalog,source,anchorDigest:tag('6'),revision:tag('7'),kernel:tag('8')};
 return {m:{version:2,id:catalog,partitions:entries},data,binding};
}
const policy={maxPartitions:1,maxStagingBytes:10000};
function reader(data){const counts={a:0,b:0,c:0};return {counts,get:async id=>{counts[id]++;return data[id];}};}
async function step(r,binding,n){let x;for(let i=0;i<n;i++)x=await r.navigateStreamed('right',binding);return x;}
function equalFrame(a,b){assert.deepEqual(a.pixels,b.pixels);assert.deepEqual(a.depth,b.depth);assert.deepEqual(a.faces,b.faces);}
function budget(s){const p=s.partitions;assert.ok(p.stagingDecodedBytes<=p.stagingUpperBound&&p.stagingUpperBound<=p.maxStagingBytes);assert.ok(p.retainedDecodedBytes+p.retainedCacheBytes<=p.maxStagingBytes);}
test('retention hits reuse private verified geometry without reads or new decoded arrays',async()=>{
 const {m,data,binding}=await sample(),a=createSpatialRuntime(),b=createSpatialRuntime(),ra=reader(data),rb=reader(data);
 const start=await a.openStream(m,ra.get,policy,m.id,{binding,budget:112});await b.openStream(m,rb.get,policy,m.id);
 for(let i=0;i<4;i++){const x=await a.navigateStreamed('right',binding),y=await b.navigateStreamed('right');equalFrame(x.frame,y.frame);budget(x.state);}
 assert.deepEqual(a.state().partitions.retainedCacheIds,['a','b']);assert.equal(a.state().partitions.retainedCacheBytes,112);
 const x=await a.navigateStreamed('reset',binding),y=await b.navigateStreamed('reset');equalFrame(x.frame,y.frame);equalFrame(x.frame,start.frame);
 assert.equal(x.state.partitions.cacheHits,1);assert.equal(x.state.partitions.reads,0);assert.equal(x.state.partitions.newDecodedBytes,0);
 assert.deepEqual(ra.counts,{a:1,b:1,c:1});assert.deepEqual(rb.counts,{a:2,b:1,c:1});budget(x.state);
});
test('retained bytes are included in preflight; rejection happens before read with old cache and world unchanged',async()=>{
 const {m,data,binding}=await sample(),r=createSpatialRuntime(),q=reader(data);
 const cap=112+2*m.partitions[2].bytes+55;
 await r.openStream(m,q.get,{...policy,maxStagingBytes:cap},m.id,{binding,budget:112});
 await step(r,binding,3);const before=r.state(),frame=r.draw();assert.equal(before.partitions.retainedCacheBytes,56);
 await assert.rejects(r.navigateStreamed('right',binding),/staging decoded budget/);assert.equal(q.counts.c,0);assert.deepEqual(r.state(),before);equalFrame(r.draw(),frame);
 const baseline=createSpatialRuntime();await baseline.openStream(m,q.get,{...policy,maxStagingBytes:cap},m.id);await step(baseline,undefined,4);assert.equal(q.counts.c,1);
});
test('bounded deterministic eviction and zero budget do not retain excess payload',async()=>{
 const {m,data,binding}=await sample();
 for(const b of [0,56]){const r=createSpatialRuntime(),q=reader(data);await r.openStream(m,q.get,policy,m.id,{binding,budget:b});await step(r,binding,4);
  assert.deepEqual(r.state().partitions.retainedCacheIds,b?['b']:[]);assert.equal(r.state().partitions.retainedCacheBytes,b);
  await r.navigateStreamed('reset',binding);assert.equal(q.counts.a,2);budget(r.state());
 }
});
test('external graph source and caller binding checked before reads, including stationary transitions',async()=>{
 const {m,data,binding}=await sample(),r=createSpatialRuntime(),q=reader(data);await r.openStream(m,q.get,policy,m.id,{binding,budget:112});
 const before=r.state(),frame=r.draw();
 for(const k of Object.keys(binding))await assert.rejects(r.navigateStreamed('left',{...binding,[k]:tag('f')}),/stale retention binding/);
 await assert.rejects(r.navigateStreamed('left'),/retention binding/);
 await assert.rejects(r.openStream(m,q.get,policy,m.id,{binding:{...binding,source:tag('f')},budget:112}),/graph source receipt/);
 await assert.rejects(r.openStream(m,q.get,policy,m.id,{binding:{...binding,catalog:tag('f')},budget:112}),/retention catalog/);
 await assert.rejects(r.openStream({...m,version:1},q.get,policy,m.id,{binding,budget:112}),/downgrade/);
 await assert.rejects(r.openStream(m,q.get,policy,m.id,{binding,budget:1500001}),/retention budget/);
 assert.deepEqual(q.counts,{a:1,b:0,c:0});assert.deepEqual(r.state(),before);equalFrame(r.draw(),frame);
});
test('corrupt next asset and failed replacement preserve retained arrays for subsequent replay',async()=>{
 const {m,data,binding}=await sample(),r=createSpatialRuntime(),q=reader(data);let bad=true;
 await r.openStream(m,async id=>{const v=await q.get(id);if(id==='c'&&bad){const copy=v.slice();copy[copy.length-1]^=1;return copy;}return v;},policy,m.id,{binding,budget:112});
 await step(r,binding,3);const before=r.state(),frame=r.draw();await assert.rejects(r.navigateStreamed('right',binding),/digest/);
 await assert.rejects(r.openStream(m,async()=>{throw Error('reader failed');},{...policy,maxPartitions:3},m.id,{binding,budget:112}),/reader failed/);
 assert.deepEqual(r.state(),before);equalFrame(r.draw(),frame);bad=false;await r.navigateStreamed('reset',binding);assert.equal(q.counts.a,1);assert.equal(r.state().partitions.cacheHits,1);
});
test('replacement binding starts a fresh cache and single world replacement clears cache',async()=>{
 const {m,data,binding}=await sample(),r=createSpatialRuntime(),q=reader(data);await r.openStream(m,q.get,policy,m.id,{binding,budget:112});await step(r,binding,2);
 const next={...binding,revision:tag('9')};await r.openStream(m,q.get,policy,m.id,{binding:next,budget:112});
 assert.equal(q.counts.a,2);assert.equal(r.state().partitions.retainedCacheBytes,0);await assert.rejects(r.navigateStreamed('left',binding),/stale/);
 await step(r,next,2);await r.load(data.a,m.partitions[0].pin);assert.equal(r.state().streaming,false);assert.equal(r.state().partitions,undefined);
});
test('gzip transport retains exact canonical geometry and avoids a second expansion on hit',async()=>{
 const {m,data,binding}=await sample(),z=structuredClone(m),compressed={};for(const e of z.partitions){compressed[e.id]=gzipSync(data[e.id]);e.transport={codec:'gzip',bytes:compressed[e.id].length};}
 const r=createSpatialRuntime(),q=reader(compressed);const start=await r.openStream(z,q.get,policy,m.id,{binding,budget:112});await step(r,binding,2);
 const end=await r.navigateStreamed('reset',binding);equalFrame(start.frame,end.frame);assert.equal(end.state.partitions.expandedReads,0);assert.equal(end.state.partitions.cacheHits,1);assert.equal(q.counts.a,1);budget(end.state);
});
test('retention transaction fences overlapping single replacement; successful commit remains coherent',async()=>{
 const {m,data,binding}=await sample(),r=createSpatialRuntime();let release,entered;const gate=new Promise(x=>release=x),ready=new Promise(x=>entered=x);
 await r.openStream(m,async id=>{if(id==='b'){entered();await gate;}return data[id];},policy,m.id,{binding,budget:112});
 await r.navigateStreamed('right',binding);const pending=r.navigateStreamed('right',binding);await ready;
 await assert.rejects(r.load(data.a,m.partitions[0].pin),/retention transaction busy/);await assert.rejects(r.navigateStreamed('right',binding),/busy/);
 release();const result=await pending;assert.deepEqual(result.state.partitions.resident,['b']);assert.deepEqual(result.state.partitions.retainedCacheIds,['a']);budget(result.state);
});
