import assert from 'node:assert/strict';
import {test} from 'node:test';
import {packGeometry,parseGeometry,sha} from './artifact.mjs';
const id={selection:{seq:2,tag:'1'.repeat(64)},frame:{seq:1,tag:'2'.repeat(64)},head:{seq:1,tag:'3'.repeat(64)},stateHash:'4'.repeat(64),objectDigest:'5'.repeat(64)};
const mesh={...id,cell:.125,vertices:Int16Array.of(-1,-1,0,1,-1,0,1,1,0,-1,1,0),triangles:Uint32Array.of(0,1,2,0,2,3)};
const enc=new TextEncoder();
test('exact portable wire, trusted identity and detached bytes',async()=>{
 const p=await packGeometry(mesh),v=await parseGeometry(p.payload,p.receipt,p.receiptDigest,id);
 assert.deepEqual(v.vertices,mesh.vertices);assert.deepEqual(v.triangles,mesh.triangles);assert.equal(p.payload.length,72);assert.deepEqual(await packGeometry(mesh),p);
 const b=p.payload.slice(),r=p.receipt.slice(),pending=parseGeometry(b,r,p.receiptDigest,id);b.fill(0);r.fill(0);assert.deepEqual(await pending,v);
 const e=await packGeometry({...mesh,vertices:new Int16Array(),triangles:new Uint32Array()});assert.equal((await parseGeometry(e.payload,e.receipt,e.receiptDigest,id)).triangles.length,0);
});
test('tampered receipt, payload, stale selection, bounds and indices refuse',async()=>{
 const p=await packGeometry(mesh),bad=p.payload.slice();bad[30]^=1;
 await assert.rejects(parseGeometry(bad,p.receipt,p.receiptDigest,id),/payload digest/);
 await assert.rejects(parseGeometry(p.payload,p.receipt,'f'.repeat(64),id),/receipt digest/);
 await assert.rejects(parseGeometry(p.payload,p.receipt,p.receiptDigest,{...id,stateHash:'f'.repeat(64)}),/stale/);
 await assert.rejects(packGeometry({...mesh,triangles:Uint32Array.of(0,1,4)}),/index/);
 await assert.rejects(packGeometry({...mesh,vertices:Int16Array.of(2177,0,0)}),/bounds/);
 // Re-pinned malformed binary must still refuse independent structural validation.
 const b=p.payload.slice();new DataView(b.buffer).setUint32(48,999,true);
 const r=JSON.parse(new TextDecoder().decode(p.receipt));r.payloadSha256=await sha(b);const raw=enc.encode(JSON.stringify(r));
 await assert.rejects(parseGeometry(b,raw,await sha(raw),id),/index/);
});
