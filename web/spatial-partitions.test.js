import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime} from './spatial-runtime.js';
import {validateManifest,coherentManifestDigest} from './spatial-partitions.js';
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

test('coherent vector: deterministic external commitment and real residency/stream parity',async()=>{
 const {m,read}=await sample(),v={version:2,receipt:m.partitions[0].pin.receipt,cell:.125,partitions:m.partitions};
 const pin=await coherentManifestDigest(v),reversed={...v,partitions:[...v.partitions].reverse()};
 assert.equal(await coherentManifestDigest(reversed),pin);
 const old=createSpatialRuntime(),r=createSpatialRuntime(),a=await old.loadPartitions(m,['a','b'],read),b=await r.loadPartitions(reversed,['a','b'],read,pin);
 assert.deepEqual(a.frame.pixels,b.frame.pixels);assert.equal(b.state.digest,pin);
 const c=await r.loadPartitions(v,['b'],()=>{throw Error('must reuse');},pin);assert.equal(c.state.partitions.reused,1);
 const d=await r.openStream(v,read,{maxPartitions:1},pin);assert.equal(d.state.streaming,true);assert.equal(d.state.digest,pin);
 const e=await r.navigateStreamed('right');assert.equal(e.state.digest,pin);assert.deepEqual(e.state.partitions.resident,['b']);
});
test('entire vector is checked before any reads, including nonresident provenance',async()=>{
 const {m,read}=await sample(),v={version:2,receipt:m.partitions[0].pin.receipt,cell:.125,partitions:m.partitions},pin=await coherentManifestDigest(v),r=createSpatialRuntime();
 await r.loadPartitions(v,['a'],read,pin);const before=r.state(),pixels=r.draw().pixels;
 let reads=0;const get=async id=>{reads++;return read(id);};
 const bad=structuredClone(v);bad.partitions.find(p=>p.id==='c').pin.receipt.stateHash=tag('9');
 await assert.rejects(r.loadPartitions(bad,['a'],get,pin),/incoherent/);
 const altered=structuredClone(v);altered.partitions.find(p=>p.id==='c').pin.digest=tag('9');
 await assert.rejects(r.openStream(altered,get,{maxPartitions:1},pin),/manifest digest/);
 await assert.rejects(r.loadPartitions(v,['a'],get),/external manifest digest/);
 const extra={...v,ignored:true};await assert.rejects(r.loadPartitions(extra,['a'],get,pin),/coherent manifest/);
 await assert.rejects(r.loadPartitions(m,['a'],get,pin),/coherent manifest/);
 assert.equal(reads,0);assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,pixels);
});
test('pinned cell mismatch and stale commitment preserve the previous complete world',async()=>{
 const {m,read}=await sample(),v={version:2,receipt:m.partitions[0].pin.receipt,cell:.125,partitions:m.partitions},pin=await coherentManifestDigest(v),r=createSpatialRuntime();
 await r.openStream(v,read,{maxPartitions:1},pin);const before=r.state(),pixels=r.draw().pixels;
 const bad={...v,cell:.25},badPin=await coherentManifestDigest(bad);
 await assert.rejects(r.openStream(bad,read,{maxPartitions:1},badPin),/partition cell mismatch/);
 await assert.rejects(r.openStream(v,read,{maxPartitions:1},badPin),/manifest digest/);
 assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,pixels);
});
test('coherent admission snapshots caller input before await and honors supersession',async()=>{
 const {m,read,all}=await sample(),v={version:2,receipt:m.partitions[0].pin.receipt,cell:.125,partitions:m.partitions},pin=await coherentManifestDigest(v),r=createSpatialRuntime();
 let release,entered;const gate=new Promise(x=>release=x),started=new Promise(x=>entered=x),ids=['a'];
 const p=r.loadPartitions(v,ids,async id=>{entered();await gate;return read(id);},pin);
 ids[0]='b';v.partitions[0].pin.digest=tag('9');await started;
 await r.load(all.b.data,all.b.entry.pin);release();await assert.rejects(p,/superseded/);
 assert.equal(r.state().digest,all.b.entry.pin.digest);
});

