import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {createJournal as original} from '../depth-chunk-journal/journal.mjs';
import {createJournal} from './journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r44-'));try{const a=join(root,'a'),b=join(root,'b');await mkdir(a,{mode:0o700});await mkdir(b,{mode:0o700});await fn(a,b);}finally{await rm(root,{recursive:true,force:true});}}
const add=async(j,b,h)=>j.append(b,await digest(b),h);
test('sixteen cold checkpoint appends preserve all R39 records, objects and geometry',()=>dirs(async(a,b)=>{
 const old=await original(args(a));let h=genesis(),visits=0,restored=0;
 for(let i=1;i<=16;i++){const j=await createJournal(args(b)),f=frame(i,(i%4)*8),x=await add(old,f,h),y=await add(j,f,h);assert.deepEqual(y,x);h=y.head;visits+=j.metrics().projectedSamples;restored+=j.metrics().restoredStates;}
 const names=await readdir(a);assert.deepEqual(await readdir(b),names);for(const n of names)assert.deepEqual(await readFile(join(a,n)),await readFile(join(b,n)));
 const cold=await createJournal(args(b));assert.deepEqual(await cold.recover(h),await old.recover(h));assert.equal(cold.metrics().projectedSamples,0);assert.equal(visits,64);assert.equal(restored,120);console.log(JSON.stringify({frames:16,identicalFiles:names.length,projected:visits,uncached:544,restored}));
}));
test('cold restore retains widened observations, fixed calibration and capacity',()=>dirs(async(a)=>{
 const f=i=>frame(i,0,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)});let h=genesis();const old=await original(args(a));for(let i=1;i<=15;i++)h=(await add(old,f(i),h)).head;
 const j=await createJournal(args(a));await assert.rejects(add(j,frame(16,0,{cell:2}),h),/cell mismatch/);const r=await add(j,f(16),h);assert.deepEqual(r.snapshot.result.voxels,[[0,0,1,65536]]);assert.equal(j.metrics().projectedSamples,4096);assert.deepEqual(await old.recover(r.head),r);await assert.rejects(add(j,f(16),r.head),/capacity/);
}));
test('historical tamper and pending tails fail closed; explicit successor head recovers',()=>dirs(async(a)=>{
 const old=await original(args(a)),one=await add(old,frame(1),genesis()),two=await add(old,frame(2,8),one.head),j=await createJournal(args(a));const p=join(a,'obj-'+one.indexHash),raw=await readFile(p);await writeFile(p,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(j.recover(two.head),/object digest/);await writeFile(p,raw);
 await assert.rejects(j.recover(one.head),/length/);await assert.rejects(add(j,frame(2),one.head),/length/);const pending=await j.recover(one.head,{allowPending:true});assert.equal(pending.pending,true);assert.deepEqual(pending.snapshot,two.snapshot);assert.deepEqual(await j.recover(two.head),two);await assert.rejects(j.recover({...two.head,tag:'0'.repeat(64)}),/trusted head/);
}));
test('failed publication and competing writers preserve authenticated checkpoint state',()=>dirs(async(a)=>{
 const old=await original(args(a)),one=await add(old,frame(1),genesis());let fail='before-link';const j=await createJournal({...args(a),phase:async p=>{if(p===fail)throw Error('injected failure');}});await assert.rejects(add(j,frame(2,8),one.head),/injected/);assert.deepEqual(await j.recover(one.head),one);fail='after-link';await assert.rejects(add(j,frame(2,8),one.head),/injected/);const pending=await j.recover(one.head,{allowPending:true});assert.equal(pending.pending,true);fail='';const two=await j.recover(pending.head),k=await createJournal(args(a));const all=await Promise.allSettled([add(j,frame(3,16),two.head),add(k,frame(3,24),two.head)]);assert.equal(all.filter(x=>x.status==='fulfilled').length,1);const winner=all.find(x=>x.status==='fulfilled').value;assert.deepEqual(await old.recover(winner.head),winner);
}));
