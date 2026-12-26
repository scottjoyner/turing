import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,writeFile,readdir,unlink,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis,seal} from '../poc009/chain.mjs';
import {recoverCheckpoint} from './recover.mjs';
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(43),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes),stream='checkpoint-r43-test';
const frame=(seq,x=0,over={})=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1,1,1,1],...over});
async function dirs(fn){const dir=await mkdtemp(join(tmpdir(),'r43-'));try{await fn({dir,key,stream,moduleBytes,moduleHash});}finally{await rm(dir,{recursive:true,force:true});}}
const add=async(j,b,h)=>j.append(b,await digest(b),h);
const recover=(cfg,h,over={})=>recoverCheckpoint({...cfg,expectedHead:h,...over});
const compare=(fast,slow)=>{const {metrics,...state}=fast;assert.deepEqual(state,slow);assert.equal(metrics.projectedSamples,0);};
test('actual R39 sixteen-frame cold replay parity at every prefix, including negative seams and missing samples',()=>dirs(async cfg=>{
 const j=await createJournal(cfg);let h=genesis(),out;compare(await recover(cfg,h),await j.recover(h));let samples=0;
 for(let i=1;i<=16;i++){const b=frame(i,(i%4-2)*8,{depth:i%3===0?[1,0,1,0]:[1,1,1,1]});out=await add(j,b,h);h=out.head;samples+=4;compare(await recover(cfg,h),out);}
 const files=await readdir(cfg.dir),before=await Promise.all(files.map(n=>readFile(join(cfg.dir,n))));const fast=await recover(cfg,h);compare(fast,await (await createJournal(cfg)).recover(h));assert.deepEqual(await Promise.all(files.map(n=>readFile(join(cfg.dir,n)))),before);console.log(JSON.stringify({frames:16,ordinaryProjectionSamples:samples,...fast.metrics,observations:fast.snapshot.result.accepted.reduce((a,b)=>a+b,0)}));
}));
test('historical corruption, missing object, symlink and stale head fail closed',()=>dirs(async cfg=>{
 const j=await createJournal(cfg),one=await add(j,frame(1),genesis()),two=await add(j,frame(2,8),one.head),p=join(cfg.dir,'obj-'+one.indexHash),raw=await readFile(p);await writeFile(p,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(recover(cfg,two.head),/digest/);await unlink(p);await assert.rejects(recover(cfg,two.head),/ENOENT/);await symlink('obj-'+two.indexHash,p);await assert.rejects(recover(cfg,two.head),/ELOOP/);await unlink(p);await writeFile(p,raw);await assert.rejects(recover(cfg,one.head),/length/);await assert.rejects(recover(cfg,{...two.head,tag:'0'.repeat(64)}),/head mismatch/);await assert.rejects(recover(cfg,two.head,{maxChunks:63}),/binding/);await assert.rejects(recover(cfg,two.head,{maxEntries:1}),/inventory budget/);compare(await recover(cfg,two.head),two);
}));
test('valid HMAC cannot substitute an incorrect world-state hash',()=>dirs(async cfg=>{
 const j=await createJournal(cfg),one=await add(j,frame(1),genesis()),p=join(cfg.dir,'frame-01.json'),a=JSON.parse(await readFile(p,'utf8')),payload=JSON.parse(Buffer.from(a.record.payload,'hex').toString('utf8'));payload[5]='1'.repeat(64);a.record=await seal(key,stream,genesis(),new TextEncoder().encode(JSON.stringify(payload)));await writeFile(p,JSON.stringify(a));await assert.rejects(recover(cfg,{seq:1,tag:a.record.tag}),/world state hash/);assert.notEqual(a.record.tag,one.head.tag);
}));
test('full resident 64-chunk checkpoint exactly matches WASM replay',()=>dirs(async cfg=>{
 const j=await createJournal(cfg);let h=genesis(),out;for(let i=1;i<=8;i++){out=await add(j,frame(i,0,{width:64,height:64,fx:i,fy:i,cx:0,cy:0,pose:[1,0,0,0,0,1,0,0,0,0,1,-1],depth:new Array(4096).fill(i)}),h);h=out.head;}
 const fast=await recover(cfg,h);compare(fast,await j.recover(h));assert.equal(fast.snapshot.result.chunks.length,64);assert.equal(fast.snapshot.result.voxels.length,32768);assert.equal(fast.snapshot.result.faces.length,10240);assert.equal(fast.snapshot.result.edges.length,112);console.log(JSON.stringify({chunks:64,voxels:32768,faces:10240,edges:112,...fast.metrics}));
}));
