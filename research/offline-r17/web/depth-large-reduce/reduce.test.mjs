import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from '../depth-large/journal.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {openReduction} from './reduce.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(50),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const cfg=dir=>({dir,key,stream:'r50b-reduction',moduleBytes,moduleHash});
const full={min:[-128,-128,-128],max:[128,128,128]};
const frame=(seq,z,over={})=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1),...over});
async function temp(fn){const d=await mkdtemp(join(tmpdir(),'r50b-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
function oracle(rows,{min,max}){let occupied=0,observations=0;for(const r of rows)if(r.slice(0,3).every((x,i)=>x>=min[i]&&x<max[i])){occupied++;observations+=r[3];}return [occupied,observations];}
test('full capacity and 128 seeded regions agree with independent replay',()=>temp(async d=>{
 const j=await createJournal(cfg(d)),w=await createWorld(moduleBytes,moduleHash);let h=genesis();for(let i=1;i<=16;i++){const f=frame(i,i-1),hash=await digest(f);h=(await j.append(f,hash,h)).head;await w.append(f,hash);}
 const c=await j.exportCheckpoint(h),before=await hashes(d),a=await openReduction(cfg(d),c.bytes,h),rows=w.voxels(),q=a.reduce(full);
 assert.deepEqual([q.occupied,q.observations],[65536,65536]);assert.deepEqual([q.occupied,q.observations],oracle(rows,full));assert.deepEqual(q.metrics,{chunkHeaders:128,intersectingChunks:128,countersVisited:65536,materializedVoxelRows:0});
 let seed=5002,visits=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};for(let i=0;i<128;i++){const min=[rand(90)-45,rand(90)-45,rand(24)-4],b={min,max:min.map(x=>x+1+rand(12))},r=a.reduce(b);assert.deepEqual([r.occupied,r.observations],oracle(rows,b));visits+=r.metrics.countersVisited;}
 assert.deepEqual(await hashes(d),before);console.log(JSON.stringify({frames:16,checkpointBytes:c.bytes.length,holdouts:128,holdoutCounterVisits:visits,...q}));
}));
test('dense single voxel retains full counter',()=>temp(async d=>{const j=await createJournal(cfg(d));let h=genesis();for(let i=1;i<=16;i++){const f=frame(i,1,{fx:4096,fy:4096,cx:0,cy:0});h=(await j.append(f,await digest(f),h)).head;}const c=await j.exportCheckpoint(h),q=(await openReduction(cfg(d),c.bytes,h)).reduce(full);assert.deepEqual([q.occupied,q.observations,q.metrics.countersVisited],[1,65536,512]);}));
test('empty, budgets and invalid bounds',()=>temp(async d=>{const j=await createJournal(cfg(d)),g=await j.exportCheckpoint(genesis());assert.equal((await openReduction(cfg(d),g.bytes,genesis())).reduce(full).occupied,0);const f=frame(1,0),h=(await j.append(f,await digest(f),genesis())).head,c=await j.exportCheckpoint(h),a=await openReduction(cfg(d),c.bytes,h),before=a.reduce(full);assert.throws(()=>a.reduce({...full,maxCounters:1}),/budget/);assert.throws(()=>a.reduce({min:[0,,0],max:[1,1,1]}),/bounds/);assert.throws(()=>a.reduce({min:[0,0,0],max:[0,1,1]}),/bounds/);assert.deepEqual(a.reduce(full),before);}));
test('immutable exact-head snapshot and corrupted checkpoint refusal',()=>temp(async d=>{const j=await createJournal(cfg(d)),f=frame(1,0),one=await j.append(f,await digest(f),genesis()),c=await j.exportCheckpoint(one.head),bytes=c.bytes.slice(),head={...one.head},pending=openReduction(cfg(d),bytes,head);bytes.fill(0);head.tag='f'.repeat(64);const a=await pending;assert.equal(a.reduce(full).observations,4096);a.summary().state.accepted[0]=0;const f2=frame(2,1),two=await j.append(f2,await digest(f2),one.head),next=await j.exportCheckpoint(two.head);assert.equal(a.reduce(full).observations,4096);await assert.rejects(openReduction(cfg(d),c.bytes,one.head),/length/);const broken=next.bytes.slice();new DataView(broken.buffer).setUint32(88,2,true);await assert.rejects(openReduction(cfg(d),broken,two.head),/conservation|commitment/);assert.equal((await openReduction(cfg(d),next.bytes,two.head)).reduce(full).observations,8192);}));
