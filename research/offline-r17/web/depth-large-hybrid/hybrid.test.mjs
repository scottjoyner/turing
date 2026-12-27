import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from '../depth-large/journal.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {openHybrid} from './hybrid.mjs';
import {openPrefix} from '../depth-large-prefix/prefix.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(51),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const cfg=dir=>({dir,key,stream:'r52-hybrid',moduleBytes,moduleHash});
const full={min:[-128,-128,-128],max:[128,128,128]};
const frame=(seq,z,over={})=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1),...over});
async function temp(fn){const d=await mkdtemp(join(tmpdir(),'r51-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
function oracle(rows,{min,max}){let n=0,m=0;for(const r of rows)if(r.slice(0,3).every((x,i)=>x>=min[i]&&x<max[i])){n++;m+=r[3];}return [n,m];}
test('full capacity and 256 seeded regional aggregates match independent replay',()=>temp(async d=>{
 const j=await createJournal(cfg(d)),w=await createWorld(moduleBytes,moduleHash);let h=genesis();for(let i=1;i<=16;i++){const f=frame(i,i-1),hash=await digest(f);h=(await j.append(f,hash,h)).head;await w.append(f,hash);}
 const c=await j.exportCheckpoint(h),before=await hashes(d),p=await openHybrid(cfg(d),c.bytes,h),rows=w.voxels(),q=p.reduce(full);
 assert.deepEqual([q.occupied,q.observations],[65536,65536]);assert.equal(q.metrics.prefixReads,2048);assert.equal(q.metrics.cacheBytes,1009236);assert.equal(p.summary().buildCounterReads,65536);
 const pure=await openPrefix(cfg(d),c.bytes,h);let seed=5201,reads=0,raw=0,oldReads=0,scanChunks=0,prefixChunks=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 for(let i=0;i<256;i++){const min=[rand(100)-50,rand(100)-50,rand(30)-7],b={min,max:min.map(x=>x+1+rand(24))},r=p.reduce(b),e=oracle(rows,b);assert.deepEqual([r.occupied,r.observations],e);const p0=pure.reduce(b);assert.deepEqual([r.occupied,r.observations],[p0.occupied,p0.observations]);const cost=r.metrics.prefixReads+r.metrics.rawCounterReads;assert.ok(cost<=p0.metrics.prefixReads);reads+=cost;oldReads+=p0.metrics.prefixReads;raw+=e[0];scanChunks+=r.metrics.scanChunks;prefixChunks+=r.metrics.prefixChunks;}
 assert.ok(scanChunks>0&&prefixChunks>0&&reads<oldReads);assert.deepEqual(await hashes(d),before);console.log(JSON.stringify({frames:16,holdouts:256,holdoutHybridReads:reads,holdoutPurePrefixReads:oldReads,holdoutScanChunks:scanChunks,holdoutPrefixChunks:prefixChunks,holdoutOccupiedRows:raw,...q}));
}));
test('maximum single voxel count and exact half-open boundaries',()=>temp(async d=>{const j=await createJournal(cfg(d));let h=genesis();for(let i=1;i<=16;i++){const f=frame(i,1,{fx:4096,fy:4096,cx:0,cy:0});h=(await j.append(f,await digest(f),h)).head;}const c=await j.exportCheckpoint(h),p=await openHybrid(cfg(d),c.bytes,h),q=p.reduce(full);assert.deepEqual([q.occupied,q.observations],[1,65536]);const small=p.reduce({min:[0,0,1],max:[1,1,2]});assert.equal(small.observations,65536);assert.equal(small.metrics.rawCounterReads,1);assert.equal(small.metrics.prefixReads,0);assert.equal(small.metrics.scanChunks,1);assert.equal(p.reduce({min:[0,0,0],max:[1,1,1]}).observations,0);}));
test('budget refusal and empty state',()=>temp(async d=>{const j=await createJournal(cfg(d)),g=await j.exportCheckpoint(genesis());assert.equal((await openHybrid(cfg(d),g.bytes,genesis(),{maxCacheBytes:84})).reduce(full).occupied,0);const f=frame(1,0),h=(await j.append(f,await digest(f),genesis())).head,c=await j.exportCheckpoint(h);await assert.rejects(openHybrid(cfg(d),c.bytes,h,{maxCacheBytes:0}),/cache budget/);const p=await openHybrid(cfg(d),c.bytes,h),q=p.reduce(full);assert.throws(()=>p.reduce({...full,maxReads:15}),/read budget/);assert.throws(()=>p.reduce({min:[0,,0],max:[1,1,1]}),/bounds/);assert.deepEqual(p.reduce(full),q);}));
test('authenticated immutable snapshot and modified checkpoint refusal',()=>temp(async d=>{const j=await createJournal(cfg(d)),f=frame(1,0),one=await j.append(f,await digest(f),genesis()),c=await j.exportCheckpoint(one.head),bytes=c.bytes.slice(),head={...one.head},pending=openHybrid(cfg(d),bytes,head);bytes.fill(0);head.tag='f'.repeat(64);const p=await pending;p.summary().state.accepted[0]=0;assert.equal(p.reduce(full).observations,4096);const f2=frame(2,1),two=await j.append(f2,await digest(f2),one.head),next=await j.exportCheckpoint(two.head);await assert.rejects(openHybrid(cfg(d),c.bytes,one.head),/length/);const broken=next.bytes.slice();new DataView(broken.buffer).setUint32(88,2,true);await assert.rejects(openHybrid(cfg(d),broken,two.head),/conservation|commitment/);assert.equal(p.reduce(full).observations,4096);assert.equal((await openHybrid(cfg(d),next.bytes,two.head)).reduce(full).observations,8192);}));
