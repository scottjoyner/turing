import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime,MAX_WORLD_BYTES} from './spatial-runtime.js';
const tag=x=>x.repeat(64);
async function fixture(z=3){
 return encodeMesh({selection:{seq:2,tag:tag('1')},frame:{seq:1,tag:tag('2')},head:{seq:1,tag:tag('3')},stateHash:tag('4'),objectDigest:tag('5'),cell:.125,vertices:Int16Array.of(0,0,z,0,1,z,1,1,z,1,0,z),triangles:Uint32Array.of(0,1,2,0,2,3),faceRows:Int16Array.of(0,0,z,4)},{min:[-2,-2,1],max:[3,3,8]});
}
test('top-level runtime verifies canonical bytes, navigates and resets',async()=>{
 const a=await fixture(),r=createSpatialRuntime();assert.throws(()=>r.navigate('right'),/no admitted/);
 const opened=await r.load(a.bytes,a.pin);assert.equal(opened.state.digest,a.pin.digest);assert.equal(opened.state.triangles,2);assert.equal(opened.frame.pixels.length,128*128*4);
 assert.equal(r.navigate('right').state.camera.x,1);assert.deepEqual(r.navigate('reset').frame.pixels,opened.frame.pixels);
});
test('rejected replacement and invalid action preserve admitted world and camera',async()=>{
 const a=await fixture(),r=createSpatialRuntime();await r.load(a.bytes,a.pin);r.navigate('right');const before=r.state(),pixels=r.draw().pixels,bad=a.bytes.slice();bad[bad.length-1]^=1;
 await assert.rejects(r.load(bad,a.pin),/digest/);await assert.rejects(r.load(new Uint8Array(MAX_WORLD_BYTES+1),a.pin),/budget/);
 assert.throws(()=>r.navigate('bad'),/action/);assert.deepEqual(r.state(),before);assert.deepEqual(r.draw().pixels,pixels);
});
test('concurrent replacement is latest-request-wins; detached bytes and pins',async()=>{
 const a=await fixture(),b=await fixture(4),r=createSpatialRuntime(),copy=Buffer.from(b.bytes),pin=structuredClone(b.pin);
 const first=r.load(a.bytes,a.pin),second=r.load(copy,pin);copy.fill(0);pin.digest=tag('f');
 await assert.rejects(first,/superseded/);assert.equal((await second).state.digest,b.pin.digest);assert.equal(r.state().revision,1);
});
