import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from './journal.mjs';
import {createWorld} from './world.mjs';
import {openCheckpointView} from './query.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(50),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const cfg=dir=>({dir,key,stream:'r48c-query',moduleBytes,moduleHash});
const plane=(seq,z,over={})=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1),...over});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function dirs(fn){const d=await mkdtemp(join(tmpdir(),'r48c-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
test('full-capacity checkpoint region queries match independent replay and bounded work',()=>dirs(async d=>{
 const j=await createJournal(cfg(d)),w=await createWorld(moduleBytes,moduleHash);let h=genesis(),last;
 for(let i=1;i<=16;i++){const b=plane(i,i-1);last=await add(j,b,h);await w.append(b,await digest(b));h=last.head;}
 const c=await j.exportCheckpoint(h),before=await hashes(d),v=await openCheckpointView(cfg(d),c.bytes,h),oracle=w.voxels();assert.equal(last.state.occupied,65536);assert.deepEqual(v.summary(),{head:h,state:last.state});
 let seed=4803,comparisons=0,visits=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 for(let i=0;i<64;i++){const min=[rand(80)-40,rand(80)-40,rand(20)-2],max=min.map(x=>x+1+rand(8)),q=v.query({min,max}),expected=oracle.filter(p=>p.slice(0,3).every((x,k)=>x>=min[k]&&x<max[k])).sort(order);assert.deepEqual(q.voxels,expected);assert.equal(q.stateHash,last.state.stateHash);assert.ok(q.metrics.countersVisited<=max.reduce((n,x,k)=>n*(x-min[k]),1));comparisons+=expected.length;visits+=q.metrics.countersVisited;}
 const seam=v.query({min:[-1,-1,7],max:[1,1,9]});assert.equal(seam.voxels.length,8);assert.equal(seam.metrics.intersectingChunks,8);assert.equal(seam.metrics.countersVisited,8);assert.equal(seam.metrics.chunksConsidered,128);
 assert.throws(()=>v.query({min:[-128,-128,-128],max:[128,128,128]}),/query capacity/);assert.deepEqual(await hashes(d),before);console.log(JSON.stringify({chunks:128,voxels:65536,holdoutQueries:64,voxelComparisons:comparisons,countersVisited:visits,seamVisits:8,fullCounterSlots:65536}));
}));
test('empty, missing, signed boundary and exact output limit',()=>dirs(async d=>{
 const j=await createJournal(cfg(d)),empty=await j.exportCheckpoint(genesis()),v=await openCheckpointView(cfg(d),empty.bytes,genesis());assert.deepEqual(v.query({min:[-128,-128,-128],max:[128,128,128]}).voxels,[]);
 const b=plane(1,0,{width:4,height:1,cx:1,cy:0,depth:[1,0,1,1],pose:[1,0,0,-127,0,1,0,127,0,0,1,-1]}),one=await add(j,b,genesis()),c=await j.exportCheckpoint(one.head),q=await openCheckpointView(cfg(d),c.bytes,one.head),bounds={min:[-128,127,0],max:[-124,128,1]};assert.deepEqual(q.query({...bounds,limit:3}).voxels,[[-128,127,0,1],[-126,127,0,1],[-125,127,0,1]]);assert.throws(()=>q.query({...bounds,limit:2}),/query capacity/);assert.deepEqual(q.query({min:[100,100,100],max:[101,101,101]}).voxels,[]);
 for(const bad of [{min:[0,,0],max:[1,1,1]},{min:[0,0,0],max:[0,1,1]},{min:[-129,0,0],max:[1,1,1]},{min:[0,0,0],max:[1,1,1],limit:4097}])assert.throws(()=>q.query(bad),/query bounds/);
}));
test('authenticated open refuses stale head and modified checkpoint or journal',()=>dirs(async d=>{
 const j=await createJournal(cfg(d)),one=await add(j,plane(1,0),genesis()),old=await j.exportCheckpoint(one.head),two=await add(j,plane(2,1),one.head),c=await j.exportCheckpoint(two.head);await assert.rejects(openCheckpointView(cfg(d),old.bytes,one.head),/length/);await assert.rejects(openCheckpointView(cfg(d),c.bytes,{...two.head,tag:'f'.repeat(64)}),/head mismatch/);const altered=c.bytes.slice();new DataView(altered.buffer).setUint32(88,2,true);await assert.rejects(openCheckpointView(cfg(d),altered,two.head),/conservation|commitment/);
 const p=join(d,'frame-01.json'),raw=await readFile(p,'utf8'),bad=JSON.parse(raw);bad.record.tag='f'.repeat(64);await writeFile(p,JSON.stringify(bad));await assert.rejects(openCheckpointView(cfg(d),c.bytes,two.head),/authentication/);await writeFile(p,raw);assert.equal((await openCheckpointView(cfg(d),c.bytes,two.head)).summary().state.occupied,8192);
}));
test('private checkpoint bytes, detached results and explicit immutable snapshot semantics',()=>dirs(async d=>{
 const j=await createJournal(cfg(d)),one=await add(j,plane(1,0),genesis()),c=await j.exportCheckpoint(one.head),b=c.bytes.slice(),head={...one.head},pending=openCheckpointView(cfg(d),b,head);b.fill(0);head.tag='f'.repeat(64);const v=await pending,bounds={min:[0,0,0],max:[1,1,2]};const q=v.query(bounds);q.voxels[0][3]=99;q.head.tag='f'.repeat(64);const s=v.summary();s.state.accepted[0]=0;assert.deepEqual(v.query(bounds).voxels,[[0,0,0,1]]);assert.deepEqual(v.summary(),{head:one.head,state:one.state});const two=await add(j,plane(2,1),one.head);assert.deepEqual(v.query(bounds).voxels,[[0,0,0,1]]);await assert.rejects(openCheckpointView(cfg(d),c.bytes,one.head),/length/);const latest=await j.exportCheckpoint(two.head),next=await openCheckpointView(cfg(d),latest.bytes,two.head);assert.deepEqual(next.query(bounds).voxels,[[0,0,0,1],[0,0,1,1]]);
}));
