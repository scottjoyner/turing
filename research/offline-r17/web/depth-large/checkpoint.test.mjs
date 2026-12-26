import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from './journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(49),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const cfg=dir=>({dir,key,stream:'r48b-test',moduleBytes,moduleHash});
const plane=(seq,z,over={})=>encode({seq,width:64,height:64,fx:1,fy:1,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1),...over});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r48b-')),dir=join(root,'journal');try{await mkdir(dir,{mode:0o700});await fn(dir,root);}finally{await rm(root,{recursive:true,force:true});}}
async function files(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
test('all sixteen prefixes and externally persisted binary checkpoint match full replay',()=>dirs(async(dir,root)=>{
 const j=await createJournal(cfg(dir));let h=genesis(),last=await j.recover(h);const empty=await j.exportCheckpoint(h);assert.equal(empty.bytes.length,84);assert.deepEqual(await j.recoverCheckpoint(empty.bytes,h),last);
 for(let i=1;i<=16;i++){last=await add(j,plane(i,i-1),h);h=last.head;const c=await j.exportCheckpoint(h);assert.deepEqual(await j.recoverCheckpoint(c.bytes,h),last);}
 const checkpoint=await j.exportCheckpoint(h),path=join(root,'checkpoint.bin');await writeFile(path,checkpoint.bytes);const before=await files(dir),cold=await createJournal(cfg(dir));assert.deepEqual(await cold.recoverCheckpoint(await readFile(path),h),await cold.recover(h));assert.deepEqual(await files(dir),before);assert.equal(checkpoint.bytes.length,262740);assert.equal(last.state.occupied,65536);console.log(JSON.stringify({prefixes:17,chunks:128,voxels:65536,checkpointBytes:checkpoint.bytes.length}));
}));
test('canonical metadata, chunk counters and committed state digest are checked',()=>dirs(async dir=>{
 const j=await createJournal(cfg(dir)),one=await add(j,plane(1,0),genesis()),{bytes}=await j.exportCheckpoint(one.head);const bad=(off,n)=>{const b=bytes.slice();new DataView(b.buffer).setUint32(off,n,true);return b;};
 await assert.rejects(j.recoverCheckpoint(bad(8,2),one.head),/header/);await assert.rejects(j.recoverCheckpoint(bad(24,1),one.head),/padding/);await assert.rejects(j.recoverCheckpoint(bad(88,65537),one.head),/counter/);await assert.rejects(j.recoverCheckpoint(bad(88,2),one.head),/conservation/);await assert.rejects(j.recoverCheckpoint(bad(84,0),one.head),/chunk order|commitment/);await assert.rejects(j.recoverCheckpoint(bytes.subarray(0,bytes.length-1),one.head),/header/);assert.deepEqual(await j.recoverCheckpoint(bytes,one.head),one);
}));
test('trusted head, history authentication, frame binding and capacity remain mandatory',()=>dirs(async dir=>{
 const j=await createJournal(cfg(dir)),one=await add(j,plane(1,0),genesis()),old=await j.exportCheckpoint(one.head),two=await add(j,plane(2,1),one.head),{bytes}=await j.exportCheckpoint(two.head);await assert.rejects(j.recoverCheckpoint(old.bytes,one.head),/length/);await assert.rejects(j.recoverCheckpoint(old.bytes,two.head),/header/);await assert.rejects(j.recoverCheckpoint(bytes,{...two.head,tag:'f'.repeat(64)}),/head mismatch/);await assert.rejects((await createJournal({...cfg(dir),maxChunks:127})).recoverCheckpoint(bytes,two.head),/journal binding/);
 const p=join(dir,'frame-01.json'),raw=await readFile(p,'utf8'),bad=JSON.parse(raw);bad.record.tag='f'.repeat(64);await writeFile(p,JSON.stringify(bad));await assert.rejects(j.recoverCheckpoint(bytes,two.head),/authentication/);await writeFile(p,raw);const changed=JSON.parse(raw),b=Buffer.from(changed.frame,'base64');b[b.length-1]^=1;changed.frame=b.toString('base64');await writeFile(p,JSON.stringify(changed));await assert.rejects(j.recoverCheckpoint(bytes,two.head),/binding|depth/);await writeFile(p,raw);assert.deepEqual(await j.recoverCheckpoint(bytes,two.head),two);
}));
test('saturated uint32 counter and caller buffer isolation',()=>dirs(async dir=>{
 const j=await createJournal(cfg(dir));let h=genesis(),last;for(let i=1;i<=16;i++){last=await add(j,plane(i,1,{fx:4096,fy:4096}),h);h=last.head;}const c=await j.exportCheckpoint(h),b=c.bytes.slice(),pending=j.recoverCheckpoint(b,h);b.fill(0);await assert.rejects(j.recover(h),/busy/);assert.deepEqual(await pending,last);assert.equal(last.state.occupied,1);assert.equal(last.state.observations,65536);assert.equal(c.bytes.length,2136);console.log(JSON.stringify({observations:65536,occupied:1,checkpointBytes:c.bytes.length}));
}));
