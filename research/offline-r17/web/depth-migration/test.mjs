import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal as legacy} from '../depth-journal/journal.mjs';
import {createJournal as incremental} from '../depth-journal-incremental/journal.mjs';
import {genesis} from '../poc009/chain.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {prepareMigration} from './migrate.mjs';
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(36),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const read=async p=>new Uint8Array(await readFile(new URL(p,import.meta.url)));
const old=await read('../poc013/fusion.wasm'),next=await read('../depth-incremental/fusion.wasm'),oldHash=await digest(old),nextHash=await digest(next);
const frame=(seq,x=0,wide=false)=>encode({seq,width:wide?64:4,height:wide?64:4,fx:wide?4096:4,fy:wide?4096:4,cx:wide?0:1.5,cy:wide?0:1.5,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:new Array(wide?4096:16).fill(wide?1:2)});
async function withDirs(fn){const root=await mkdtemp(join(tmpdir(),'turing-r36-'));try{const dir=join(root,'source'),dest=join(root,'target');await mkdir(dir,{mode:0o700});await mkdir(dest,{mode:0o700});await fn({source:{dir,key,stream:'legacy',moduleBytes:old,moduleHash:oldHash},target:{dir:dest,key,stream:'incremental',moduleBytes:next,moduleHash:nextHash}});}finally{await rm(root,{recursive:true,force:true});}}
async function append(j,b,h){return j.append(b,await digest(b),h);}
async function populate(source,n,wide=false){const j=await legacy(source);let out;for(let i=1;i<=n;i++)out=await append(j,frame(i,wide?0:i%3,wide),out?.head??genesis());return out;}
async function rawFiles(dir){return Promise.all((await readdir(dir)).filter(n=>n.startsWith('frame-')).sort().map(n=>readFile(join(dir,n),'utf8')));}
test('migrate authenticated legacy geometry, preserve original bytes and resume from explicit head',()=>withDirs(async cfg=>{
 const src=await populate(cfg.source,5),before=await rawFiles(cfg.source.dir);let plan=await prepareMigration({...cfg,sourceHead:src.head});assert.equal(plan.frameCount,5);let h=genesis(),out;
 for(let i=1;i<=5;i++){if(i===3)plan=await prepareMigration({...cfg,sourceHead:src.head});out=await plan.advance(h);assert.equal(out.head.seq,i);h=out.head;assert.equal(out.complete,i===5);}
 assert.deepEqual(out.snapshot.result,src.snapshot.result);assert.notEqual(out.snapshot.head.tag,src.snapshot.head.tag);assert.deepEqual(await rawFiles(cfg.source.dir),before);assert.deepEqual(await plan.advance(h),out);assert.deepEqual(await plan.inspect(h),out);console.log(JSON.stringify({frames:5,observations:out.snapshot.result.accepted.reduce((a,b)=>a+b,0),geometry:'exact',sourceUnchanged:true}));
}));
test('source authentication, tamper, pending tail and domain alias fail before destination writes',()=>withDirs(async cfg=>{
 const one=await populate(cfg.source,1),j=await legacy(cfg.source),two=await append(j,frame(2),one.head),p=join(cfg.source.dir,'frame-02.json'),raw=await readFile(p,'utf8');
 await assert.rejects(prepareMigration({...cfg,sourceHead:one.head}),/length/);await assert.rejects(prepareMigration({...cfg,sourceHead:{...two.head,tag:'0'.repeat(64)}}),/head mismatch/);
 await assert.rejects(prepareMigration({...cfg,target:{...cfg.target,dir:cfg.source.dir},sourceHead:two.head}),/distinct/);await assert.rejects(prepareMigration({...cfg,target:{...cfg.target,stream:cfg.source.stream},sourceHead:two.head}),/distinct/);
 const a=JSON.parse(raw),b=Buffer.from(a.frame,'base64');b.writeFloatLE(3,96);a.frame=b.toString('base64');await writeFile(p,JSON.stringify(a));await assert.rejects(prepareMigration({...cfg,sourceHead:two.head}),/replay binding/);assert.deepEqual(await readdir(cfg.target.dir),[]);await writeFile(p,raw);
}));
test('valid unrelated destination prefix is refused without overwriting it',()=>withDirs(async cfg=>{
 const src=await populate(cfg.source,3),j=await incremental(cfg.target),wrong=await append(j,frame(1,7),genesis()),before=await rawFiles(cfg.target.dir),plan=await prepareMigration({...cfg,sourceHead:src.head});await assert.rejects(plan.advance(wrong.head),/prefix mismatch/);assert.deepEqual(await rawFiles(cfg.target.dir),before);
}));
test('published successor must be independently inspected and explicitly adopted',()=>withDirs(async cfg=>{
 const src=await populate(cfg.source,3),plan=await prepareMigration({...cfg,sourceHead:src.head}),one=await plan.advance(genesis()),two=await plan.advance(one.head);
 await assert.rejects(plan.advance(one.head),/length/);const pending=await plan.inspect(one.head,{allowPending:true});assert.equal(pending.pending,true);assert.equal(pending.complete,false);assert.deepEqual(pending.head,two.head);
 const resumed=await prepareMigration({...cfg,sourceHead:src.head}),three=await resumed.advance(pending.head);assert.equal(three.complete,true);assert.deepEqual(three.snapshot.result,src.snapshot.result);
}));
test('legacy saturation boundary migrates without loss and permits widened frame sixteen',()=>withDirs(async cfg=>{
 const src=await populate(cfg.source,15,true),plan=await prepareMigration({...cfg,sourceHead:src.head});let h=genesis(),out;for(let i=1;i<=15;i++){out=await plan.advance(h);h=out.head;}assert.deepEqual(out.snapshot.result.voxels,[[16,16,17,61440]]);assert.equal(out.complete,true);const j=await incremental(cfg.target),sixteen=await append(j,frame(16,0,true),h);assert.deepEqual(sixteen.snapshot.result.voxels,[[16,16,17,65536]]);assert.deepEqual((await j.recover(sixteen.head)).snapshot,sixteen.snapshot);await assert.rejects(plan.inspect(sixteen.head),/prefix mismatch/);console.log(JSON.stringify({migrated:61440,extended:65536,frames:16}));
}));
