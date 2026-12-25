import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readdir,readFile,writeFile,unlink,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createJournal} from './journal.mjs';
import {args,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {createWorld} from '../depth-chunks/world.mjs';
async function dirs(fn){const d=await mkdtemp(join(tmpdir(),'r39-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
const add=async(j,b,h)=>j.append(b,await digest(b),h);
const objects=async d=>(await readdir(d)).filter(n=>n.startsWith('obj-'));
async function crash(d,stage,h){const c=fork(new URL('./crash.mjs',import.meta.url),[d,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']}),exit=once(c,'exit');let timer;try{assert.equal(await Promise.race([once(c,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,r)=>{timer=setTimeout(()=>r(Error('timeout')),10000);})]),stage);}finally{clearTimeout(timer);c.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);}
test('cross-chunk durable index, deduplication and exact independent world replay',()=>dirs(async d=>{
 const cfg=args(d),j=await createJournal(cfg),w=await createWorld(cfg.moduleBytes,cfg.moduleHash);let h=genesis(),out;
 for(let i=1;i<=8;i++){const b=frame(i,8*(i-1)),hash=await digest(b);out=await j.append(b,hash,h);assert.deepEqual(out.snapshot,await w.append(b,hash,w.snapshot().head));h=out.head;}
 const index=JSON.parse(await readFile(join(d,'obj-'+out.indexHash),'utf8'));assert.equal(index[1].length,9);assert.equal(out.snapshot.result.edges.length,8);const count=(await objects(d)).length;assert.ok(count<8*10);const cold=await createJournal(cfg);assert.deepEqual(await cold.recover(h),out);console.log(JSON.stringify({frames:8,chunks:9,edges:8,objects:count}));
}));
test('four SIGKILL boundaries: staged objects invisible, published tail explicitly recovered',()=>dirs(async d=>{
 let j=await createJournal(args(d)),h=genesis(),pending=0;for(const stage of ['objects-synced','before-link','after-link','after-sync']){await crash(d,stage,h);j=await createJournal(args(d));if(stage==='objects-synced'||stage==='before-link'){assert.equal((await j.recover(h)).head.seq,h.seq);assert.ok((await objects(d)).length>0);}else{await assert.rejects(j.recover(h),/length/);const r=await j.recover(h,{allowPending:true});assert.equal(r.pending,true);await assert.rejects(add(j,frame(h.seq+1),h),/length/);h=r.head;assert.equal((await j.recover(h)).pending,false);pending++;}}
 assert.equal(h.seq,2);console.log(JSON.stringify({sigkill:4,pending,finalSeq:h.seq}));
}));
test('referenced chunk corruption, missing index, symlink and wrong trusted head refused',()=>dirs(async d=>{
 const j=await createJournal(args(d)),one=await add(j,frame(1),genesis()),p=join(d,'obj-'+one.indexHash),raw=await readFile(p,'utf8'),idx=JSON.parse(raw),chunk=join(d,'obj-'+idx[1][0][3]),data=await readFile(chunk,'utf8');
 await writeFile(chunk,data+' ');await assert.rejects(j.recover(one.head),/object mismatch/);await writeFile(chunk,data);await unlink(p);await assert.rejects(j.recover(one.head),/ENOENT/);await symlink(chunk,p);await assert.rejects(j.recover(one.head),/ELOOP/);await unlink(p);await writeFile(p,raw);await assert.rejects(j.recover({...one.head,tag:'f'.repeat(64)}),/trusted head/);assert.deepEqual(await j.recover(one.head),one);
}));
test('capacity rejection is atomic; competing publications and caller mutation isolated',()=>dirs(async d=>{
 const cfg={...args(d),maxChunks:2},a=await createJournal(cfg),b=await createJournal(cfg),h=genesis(),r=await Promise.allSettled([add(a,frame(1),h),add(b,frame(1,1),h)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);const one=r.find(x=>x.status==='fulfilled').value;assert.deepEqual(await a.recover(one.head),one);
 const n=(await objects(d)).length;await assert.rejects(add(a,frame(2,32),one.head),/chunk capacity/);assert.equal((await objects(d)).length,n);assert.deepEqual(await a.recover(one.head),one);
 const bytes=frame(2),hash=await digest(bytes),pending=a.append(bytes,hash,one.head);bytes.fill(0);await assert.rejects(a.recover(one.head),/busy/);const two=await pending;assert.deepEqual(await b.recover(two.head),two);
 await assert.rejects((await createJournal({...cfg,maxChunks:3})).recover(two.head),/replay binding/);
}));
test('full 64-chunk resident capacity, 32768 occupied voxels and atomic 65th chunk refusal',()=>dirs(async d=>{
 const cfg=args(d),j=await createJournal(cfg);let h=genesis(),out;
 for(let i=1;i<=8;i++){const b=frame(i,0,{width:64,height:64,fx:i,fy:i,cx:0,cy:0,pose:[1,0,0,0,0,1,0,0,0,0,1,-1],depth:new Array(4096).fill(i)});out=await add(j,b,h);h=out.head;}
 assert.equal(out.snapshot.result.chunks.length,64);assert.equal(out.snapshot.result.voxels.length,32768);assert.equal(out.snapshot.result.faces.length,2*(64*64+64*8+64*8));assert.equal(out.snapshot.result.edges.length,112);assert.ok(out.snapshot.result.voxels.every(v=>v[3]===1));
 const n=(await objects(d)).length;await assert.rejects(add(j,frame(9,0,{width:1,cx:0,depth:[9]}),h),/chunk capacity/);assert.equal((await objects(d)).length,n);assert.deepEqual(await (await createJournal(cfg)).recover(h),out);console.log(JSON.stringify({residentChunks:64,voxels:32768,faces:out.snapshot.result.faces.length,edges:112,objects:n,overflow:'rejected'}));
}));
