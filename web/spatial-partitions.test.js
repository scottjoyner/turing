import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime} from './spatial-runtime.js';
import {validateManifest} from './spatial-partitions.js';
const tag=x=>x.repeat(64);
async function fixture(x,id){
 const a=await encodeMesh({selection:{seq:2,tag:tag('1')},frame:{seq:1,tag:tag('2')},head:{seq:1,tag:tag('3')},stateHash:tag('4'),objectDigest:tag('5'),cell:.125,vertices:Int16Array.of(x,0,3,x,1,3,x+1,1,3,x+1,0,3),triangles:Uint32Array.of(0,1,2,0,2,3),faceRows:Int16Array.of(x,0,3,4)},{min:[x,0,2],max:[x+1,2,5]});
 return {entry:{id,bytes:a.bytes.length,pin:a.pin},data:a.bytes};
}
async function sample(){
 const a=await fixture(-1,'a'),b=await fixture(0,'b'),c=await fixture(1,'c'),all={a,b,c};
 return {m:{version:1,id:tag('a'),partitions:[c.entry,b.entry,a.entry]},read:async id=>all[id].data,all};
}
test('canonical partition residency, deterministic order, reuse and eviction',async()=>{
 const {m,read}=await sample(),r=createSpatialRuntime();
 const a=await r.loadPartitions(m,['b','a'],read);assert.equal(a.state.triangles,4);assert.deepEqual(a.state.partitions.resident,['a','b']);assert.equal(a.state.partitions.reads,2);
 r.navigate('right');const b=await r.loadPartitions(m,['c','b'],read);assert.equal(b.state.camera.x,1);assert.equal(b.state.partitions.reused,1);assert.equal(b.state.partitions.reads,1);assert.deepEqual(b.state.partitions.evicted,['a']);
 const c=await r.loadPartitions(m,['b','c'],()=>{throw Error('must reuse');});assert.deepEqual(c.frame.pixels,b.frame.pixels);assert.equal(c.state.partitions.reused,2);
});
test('failed update is atomic; manifest pin changes cannot reuse old geometry',async()=>{
 const {m,read,all}=await sample(),r=createSpatialRuntime();await r.loadPartitions(m,['a'],read);const before=r.state(),pixels=r.draw().pixels;
 await assert.rejects(r.loadPartitions(m,['a','b'],async id=>{const b=all[id].data.slice();b[b.length-1]^=1;return b;}),/digest/);
 assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,pixels);
 const changed=structuredClone(m);changed.partitions.find(e=>e.id==='a').pin.digest=tag('f');
 await assert.rejects(r.loadPartitions(changed,['a'],read),/digest/);assert.deepEqual(r.state(),before);
});
test('overlap, unknown ids, duplicate ids and declared byte budget refused',async()=>{
 const {m,read}=await sample(),r=createSpatialRuntime();const bad=structuredClone(m);bad.partitions[1].pin.bounds=bad.partitions[0].pin.bounds;
 assert.throws(()=>validateManifest(bad),/overlapping/);await assert.rejects(r.loadPartitions(m,['q'],read),/unknown/);await assert.rejects(r.loadPartitions(m,['a','a'],read),/budget/);
 for(const e of bad.partitions)e.bytes=1000000;bad.partitions[1].pin.bounds=m.partitions[1].pin.bounds;
 await assert.rejects(r.loadPartitions(bad,['a','b'],()=>{throw Error('must not read');}),/byte budget/);
});
test('single world replacement supersedes a pending partition transaction',async()=>{
 const {m,all}=await sample(),r=createSpatialRuntime();let release;const gate=new Promise(resolve=>release=resolve);
 const p=r.loadPartitions(m,['a'],async()=>{await gate;return all.a.data;});await assert.rejects(r.loadPartitions(m,['b'],async()=>all.b.data),/busy/);
 await r.load(all.b.data,all.b.entry.pin);release();await assert.rejects(p,/superseded/);assert.equal(r.state().digest,all.b.entry.pin.digest);
});
test('camera-directed transactions reuse combined scene, switch residency, and reset deterministically',async()=>{
 const {m,read}=await sample(),r=createSpatialRuntime();let reads=0;const get=async id=>{reads++;return read(id);};
 const first=await r.openStream(m,get,{maxPartitions:1});assert.equal(first.state.streaming,true);
 assert.deepEqual(first.state.partitions.resident,['a']);
 const stay=await r.navigateStreamed('left');assert.equal(stay.state.partitions.combinedReused,true);assert.equal(reads,1);
 await r.navigateStreamed('right');const next=await r.navigateStreamed('right');assert.deepEqual(next.state.partitions.resident,['b']);assert.equal(reads,2);assert.deepEqual(next.state.partitions.evicted,['a']);
 const reset=await r.navigateStreamed('reset');assert.deepEqual(reset.frame.pixels,first.frame.pixels);assert.deepEqual(reset.state.partitions.resident,['a']);
});
test('stream refusal preserves camera and world; concurrent navigation is fenced',async()=>{
 const {m,read,all}=await sample(),r=createSpatialRuntime();let block=false,release;const gate=new Promise(resolve=>release=resolve);
 await r.openStream(m,async id=>{if(block){await gate;const b=all[id].data.slice();b[b.length-1]^=1;return b;}return read(id);},{maxPartitions:1});
 const before=r.state(),frame=r.draw().pixels;block=true;const p=r.navigateStreamed('right');
 await assert.rejects(r.navigateStreamed('right'),/busy/);assert.throws(()=>r.navigate('right'),/transactional/);release();await assert.rejects(p,/digest/);assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,frame);
});
test('compressed transport uses canonical pins and preserves exact rendered frame',async()=>{
 const {gzipSync}=await import('node:zlib'),{m,read,all}=await sample(),a=createSpatialRuntime(),b=createSpatialRuntime();
 const raw=await a.openStream(m,read,{maxPartitions:3}),z=structuredClone(m),compressed={};
 for(const e of z.partitions){const bytes=gzipSync(all[e.id].data);assert.ok(bytes.length<e.bytes);compressed[e.id]=bytes;e.transport={codec:'gzip',bytes:bytes.length};}
 const packed=await b.openStream(z,async(id,n)=>{assert.equal(n,compressed[id].length);return compressed[id];},{maxPartitions:3});
 assert.deepEqual(packed.frame.pixels,raw.frame.pixels);assert.equal(packed.state.partitions.encodedBytes,raw.state.partitions.encodedBytes);
 assert.equal(packed.state.partitions.expandedReads,3);assert.ok(packed.state.partitions.transportReadBytes<packed.state.partitions.canonicalReadBytes);
 const step=await b.navigateStreamed('right');assert.equal(step.state.partitions.transportReadBytes,0);assert.equal(step.state.partitions.expandedReads,0);assert.equal(step.state.partitions.newDecodedBytes,0);assert.equal(step.state.partitions.stagingDecodedBytes,step.state.partitions.retainedDecodedBytes);assert.equal(packed.state.partitions.stagingDecodedBytes,packed.state.partitions.retainedDecodedBytes);
});
test('compressed expansion bound, short output and wrong canonical digest refuse transactionally',async()=>{
 const {gzipSync}=await import('node:zlib'),{m,read,all}=await sample(),r=createSpatialRuntime();await r.loadPartitions(m,['a'],read);const before=r.state(),pixels=r.draw().pixels;
 for(const [payload,reason] of [[new Uint8Array(all.a.data.length+1),/expanded partition budget/],[new Uint8Array(12),/expanded partition length/],[new Uint8Array(all.a.data.length),/artifact digest/]]){
  const zip=gzipSync(payload),z=structuredClone(m);z.partitions.find(e=>e.id==='a').transport={codec:'gzip',bytes:zip.length};
  await assert.rejects(r.loadPartitions(z,['a'],async()=>zip),reason);assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,pixels);
 }
});
test('complete manifest receipt coherence is checked before any partition read',async()=>{
 const {m,read}=await sample(),r=createSpatialRuntime();await r.openStream(m,read,{maxPartitions:1});const before=r.state(),pixels=r.draw().pixels;
 for(const field of ['selection','frame','catalog','stateHash','objectDigest']){
  const mixed=structuredClone(m),entry=mixed.partitions.find(e=>e.id==='c');
  if(typeof entry.pin.receipt[field]==='object')entry.pin.receipt[field].tag=tag('e');else entry.pin.receipt[field]=tag('e');
  let reads=0;await assert.rejects(r.openStream(mixed,async id=>{reads++;return read(id);},{maxPartitions:1}),/incoherent partition receipts/);
  assert.equal(reads,0);assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,pixels);
 }
});
test('manifest receipt comparison tolerates property ordering, refuses malformed unselected members',async()=>{
 const {m,read}=await sample(),r=createSpatialRuntime(),p=structuredClone(m),q=p.partitions[0].pin.receipt;
 p.partitions[0].pin.receipt={objectDigest:q.objectDigest,stateHash:q.stateHash,catalog:q.catalog,frame:q.frame,selection:q.selection};
 await r.openStream(p,read,{maxPartitions:1});const before=r.state();delete p.partitions[0].pin.receipt.frame;
 await assert.rejects(r.openStream(p,()=>{throw Error('must not read');},{maxPartitions:1}),/partition receipt/);assert.deepEqual(r.state(),before);
});
