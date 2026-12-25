import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal as original} from './r35-original.mjs';
import {createJournal as cached} from './journal.mjs';
import {args,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const append=async(j,b,h)=>j.append(b,await digest(b),h);
test('published R35 records and cached R36 records are byte-identical and mutually readable',async()=>{
 const a=await mkdtemp(join(tmpdir(),'r36-original-')),b=await mkdtemp(join(tmpdir(),'r36-cached-'));
 try{
  const x=await original(args(a)),y=await cached(args(b));let h=genesis();
  for(let i=1;i<=8;i++){
   const f=frame(i,i%3,i%2===0),p=await append(x,f,h),q=await append(y,f,h);assert.deepEqual(q,p);h=p.head;
   const file='frame-'+String(i).padStart(2,'0')+'.json';assert.deepEqual(await readFile(join(a,file)),await readFile(join(b,file)));
  }
  const upgrade=await cached(args(a)),downgrade=await original(args(b));assert.deepEqual(await upgrade.recover(h),await downgrade.recover(h));
  const p=await append(upgrade,frame(9,1),h),q=await append(downgrade,frame(9,1),h);assert.deepEqual(p,q);
  assert.deepEqual(await x.recover(p.head),p);assert.deepEqual(await y.recover(q.head),q);assert.deepEqual(await readFile(join(a,'frame-09.json')),await readFile(join(b,'frame-09.json')));
  console.log(JSON.stringify({suite:'abi-compat',identicalRecords:9,upgrade:true,downgrade:true,head:p.head}));
 }finally{await rm(a,{recursive:true,force:true});await rm(b,{recursive:true,force:true});}
});
