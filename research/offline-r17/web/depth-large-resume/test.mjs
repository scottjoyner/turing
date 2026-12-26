import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal as fullJournal} from '../depth-large/journal.mjs';
import {createJournal} from './journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(50),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const cfg=dir=>({dir,key,stream:'r48c-test',moduleBytes,moduleHash});
const plane=(seq,z,over={})=>encode({seq,width:64,height:64,fx:1,fy:1,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1),...over});
const add=async(j,b,h,c)=>j.appendCheckpoint(b,await digest(b),h,c);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r48c-'));try{const a=join(root,'a'),b=join(root,'b');await mkdir(a,{mode:0o700});await mkdir(b,{mode:0o700});await fn(a,b);}finally{await rm(root,{recursive:true,force:true});}}
async function files(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await readFile(join(dir,n))]));}
const result=({head,pending,state})=>({head,pending,state});
test('sixteen cold appends preserve original frame receipts and checkpoints byte for byte',()=>dirs(async(a,b)=>{
 const old=await fullJournal(cfg(a));let h=genesis(),checkpoint=(await old.exportCheckpoint(h)).bytes,visits=0,last;
 for(let i=1;i<=16;i++){const j=await createJournal(cfg(b)),f=plane(i,i-1),out=await add(j,f,h,checkpoint);last=await old.append(f,await digest(f),h);assert.deepEqual(result(out),last);h=out.head;checkpoint=out.bytes;visits+=out.projectedSamples;assert.deepEqual(checkpoint,(await old.exportCheckpoint(h)).bytes);}
 assert.deepEqual(await files(a),await files(b));assert.equal(last.state.occupied,65536);assert.equal(last.state.chunks,128);assert.equal(visits,65536);const j=await createJournal(cfg(b)),view=await j.openCheckpointView(checkpoint,h);assert.deepEqual(view.snapshot(),last.state);assert.equal(view.metrics().projectedSamples,0);const q=view.query({min:[7,7,7],max:[9,9,9]});assert.equal(q.scannedChunks,8);assert.equal(q.scannedCounters,8);assert.equal(q.voxels.length,8);assert.deepEqual(await j.recover(h),last);console.log(JSON.stringify({frames:16,identicalRecords:16,chunks:128,occupied:65536,checkpointBytes:checkpoint.length,projectedSamples:visits,fullReplayAppendVisits:4096*136,selectiveCounters:q.scannedCounters}));
}));
test('signed selective queries match independent analytical fixture, isolated immutable view',()=>dirs(async(a)=>{
 const j=await createJournal(cfg(a)),f=plane(1,1,{width:4,height:1,cx:1.5,cy:0,depth:[1,1,1,1]}),empty=(await j.exportCheckpoint(genesis())).bytes,one=await add(j,f,genesis(),empty),input=one.bytes.slice(),pending=j.openCheckpointView(input,one.head);input.fill(0);await assert.rejects(j.recover(one.head),/busy/);const view=await pending;
 assert.deepEqual(view.query({min:[-2,0,1],max:[2,1,2]}),{voxels:[[-2,0,1,1],[-1,0,1,1],[0,0,1,1],[1,0,1,1]],scannedChunks:2,scannedCounters:4});assert.equal(view.countAt(-1,0,1),1);assert.equal(view.countAt(2,0,1),0);assert.throws(()=>view.query({min:[-2,0,1],max:[2,1,2],limit:3}),/capacity/);assert.throws(()=>view.query({min:[0,0,0],max:[0,1,1]}),/bounds/);const s=view.snapshot();s.accepted[0]=99;const h=view.head();h.tag='f'.repeat(64);assert.deepEqual(view.snapshot(),one.state);assert.deepEqual(view.head(),one.head);assert.equal(view.append,undefined);assert.equal(view.metrics().projectedSamples,0);const two=await add(j,plane(2,1,{width:1,height:1,cx:0,cy:0,depth:[1]}),one.head,one.bytes);assert.equal(view.countAt(0,0,1),1);assert.equal((await j.openCheckpointView(two.bytes,two.head)).countAt(0,0,1),2);await assert.rejects(j.openCheckpointView(one.bytes,one.head),/length/);
}));
test('wrong checkpoint or journal history refuses before publication',()=>dirs(async(a)=>{
 const j=await createJournal(cfg(a)),empty=(await j.exportCheckpoint(genesis())).bytes,one=await add(j,plane(1,0),genesis(),empty),before=await files(a),f=plane(2,1),bad=one.bytes.slice();new DataView(bad.buffer).setUint32(88,65537,true);await assert.rejects(add(j,f,one.head,bad),/counter/);await assert.rejects(add(j,f,one.head,empty),/header/);assert.deepEqual(await files(a),before);const p=join(a,'frame-01.json'),raw=await readFile(p,'utf8'),record=JSON.parse(raw);record.record.tag='f'.repeat(64);await writeFile(p,JSON.stringify(record));await assert.rejects(add(j,f,one.head,one.bytes),/authentication/);await writeFile(p,raw);assert.deepEqual(await files(a),before);assert.deepEqual(await j.recoverCheckpoint(one.bytes,one.head),result(one));
}));
test('capacity and calibration refusal are atomic; full replay recovers explicit pending successor',()=>dirs(async(a)=>{
 let fail=false;const j=await createJournal({...cfg(a),phase:async p=>{if(fail&&p==='after-link')throw Error('injected');}}),empty=(await j.exportCheckpoint(genesis())).bytes,one=await add(j,plane(1,0),genesis(),empty),two=await add(j,plane(2,8),one.head,one.bytes),before=await files(a);await assert.rejects(add(j,plane(3,16),two.head,two.bytes),/chunk capacity/);await assert.rejects(add(j,plane(3,1,{cell:2}),two.head,two.bytes),/cell mismatch/);assert.deepEqual(await files(a),before);fail=true;await assert.rejects(add(j,plane(3,1),two.head,two.bytes),/injected/);await assert.rejects(j.openCheckpointView(two.bytes,two.head),/length/);const pending=await j.recover(two.head,{allowPending:true});assert.equal(pending.pending,true);const cp=await j.exportCheckpoint(pending.head);assert.equal(cp.state.occupied,12288);assert.deepEqual((await j.openCheckpointView(cp.bytes,cp.head)).snapshot(),cp.state);
}));
test('competing restored writers admit exactly one successor and copy input buffers',()=>dirs(async(a)=>{
 const j=await createJournal(cfg(a)),k=await createJournal(cfg(a)),empty=(await j.exportCheckpoint(genesis())).bytes,one=await add(j,plane(1,0),genesis(),empty),b=plane(2,1),hash=await digest(b),c=one.bytes.slice(),p=j.appendCheckpoint(b,hash,one.head,c);b.fill(0);c.fill(0);const all=await Promise.allSettled([p,add(k,plane(2,8),one.head,one.bytes)]);assert.equal(all.filter(x=>x.status==='fulfilled').length,1);const winner=all.find(x=>x.status==='fulfilled').value;assert.deepEqual(await (await fullJournal(cfg(a))).recover(winner.head),result(winner));assert.equal((await readdir(a)).length,2);assert.equal(winner.projectedSamples,4096);
}));
