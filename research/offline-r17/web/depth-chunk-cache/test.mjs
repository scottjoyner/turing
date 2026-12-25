import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from './journal.mjs';
import {createJournal as original} from '../depth-chunk-journal/journal.mjs';
import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function dirs(fn){const a=await mkdtemp(join(tmpdir(),'r42-a-')),b=await mkdtemp(join(tmpdir(),'r42-b-'));try{await fn(a,b);}finally{await rm(a,{recursive:true,force:true});await rm(b,{recursive:true,force:true});}}
test('exact R39 ABI parity, warm reuse and cold replay',()=>dirs(async(a,b)=>{
 const j=await createJournal(args(a)),old=await original(args(b));let h=genesis(),last;
 for(let i=1;i<=16;i++){const f=frame(i,(i%4)*8);last=await add(j,f,h);assert.deepEqual(last,await add(old,f,h));h=last.head;}
 const files=(await readdir(a)).sort();assert.deepEqual(files,(await readdir(b)).sort());for(const f of files)assert.deepEqual(await readFile(join(a,f)),await readFile(join(b,f)));
 assert.equal(j.metrics().projectedSamples,64);assert.equal(j.metrics().reusedRecords,120);assert.deepEqual(await j.recover(h),last);assert.equal(j.metrics().projectedSamples,64);
 const cold=await createJournal(args(a));assert.deepEqual(await cold.recover(h),last);assert.equal(cold.metrics().projectedSamples,64);assert.deepEqual(await cold.recover(h),last);assert.equal(cold.metrics().projectedSamples,64);console.log(JSON.stringify({records:16,objects:files.length-16,projected:64,uncached:544,cold:64}));
}));
test('warm recovery still verifies superseded objects and discards cache after failure',()=>dirs(async a=>{
 const j=await createJournal(args(a)),one=await add(j,frame(1),genesis()),two=await add(j,frame(2),one.head),p=join(a,'obj-'+one.indexHash),raw=await readFile(p);await writeFile(p,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(j.recover(two.head),/object mismatch/);await writeFile(p,raw);assert.deepEqual(await j.recover(two.head),two);assert.ok(j.metrics().projectedSamples>8);
}));
test('external extension, explicit adoption and failed publication do not poison cache',()=>dirs(async a=>{
 let fail=false;const j=await createJournal({...args(a),phase:async p=>{if(fail&&p==='before-link')throw Error('injected');}}),one=await add(j,frame(1),genesis()),old=await original(args(a)),two=await add(old,frame(2,8),one.head);const pending=await j.recover(one.head,{allowPending:true});assert.equal(pending.pending,true);assert.deepEqual(pending.snapshot,two.snapshot);assert.equal(j.metrics().projectedSamples,8);assert.deepEqual(await j.recover(two.head),two);fail=true;await assert.rejects(add(j,frame(3,16),two.head),/injected/);assert.deepEqual(await j.recover(two.head),two);fail=false;const three=await add(j,frame(3,24),two.head);assert.deepEqual(await old.recover(three.head),three);
}));
