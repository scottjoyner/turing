import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openIndexedView} from './query.mjs';
import {openCheckpointView} from '../depth-large/query.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(130),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const cfg=dir=>({dir,key,stream:'r52c-index',moduleBytes,moduleHash});
const plane=i=>encode({seq:i,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,i-2],depth:Array(4096).fill(1)});
async function dirs(fn){const d=await mkdtemp(join(tmpdir(),'r52c-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
async function hashes(d){return Promise.all((await readdir(d)).sort().map(async n=>[n,await digest(await readFile(join(d,n)))]));}
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
test('full capacity index matches independent replay and binary scan across seeded regions',()=>dirs(async d=>{
 const j=await createJournal(cfg(d)),w=await createWorld(moduleBytes,moduleHash);let h=genesis();
 for(let i=1;i<=16;i++){const b=plane(i),sha=await digest(b);h=(await j.append(b,sha,h)).head;await w.append(b,sha);}
 const cp=await j.exportCheckpoint(h),before=await hashes(d),a=await openIndexedView(cfg(d),cp.bytes,h),b=await openCheckpointView(cfg(d),cp.bytes,h),oracle=w.voxels();
 assert.equal(oracle.length,65536);assert.equal(a.summary().indexBytes,33024);
 let seed=5203,rows=0,probes=0,scanProbes=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)%n;};
 for(let i=0;i<192;i++){
  const min=[rand(96)-48,rand(96)-48,rand(32)-8],max=min.map(x=>x+1+rand(8)),q={min,max};
  const expected=oracle.filter(v=>v.slice(0,3).every((x,k)=>x>=min[k]&&x<max[k])).sort(order),r=a.query(q),s=a.query({...q,strategy:'scan'}),f=a.query({...q,strategy:'indexed'});
  for(const v of [r,s,f,b.query(q)])assert.deepEqual(v.voxels,expected);
  assert.equal(r.metrics.countersVisited,s.metrics.countersVisited);assert.ok(r.metrics.probes<=128);rows+=expected.length;probes+=r.metrics.probes;scanProbes+=s.metrics.probes;
 }
 const seam=a.query({min:[-1,-1,7],max:[1,1,9]});assert.equal(seam.metrics.probes,8);assert.equal(seam.metrics.countersVisited,8);
 const miss=a.query({min:[100,100,100],max:[101,101,101]});assert.equal(miss.metrics.probes,1);assert.equal(miss.metrics.countersVisited,0);
 assert.throws(()=>a.query({min:[-128,-128,-128],max:[128,128,128],strategy:'indexed'}),/index probe budget/);
 assert.throws(()=>a.query({min:[-128,-128,-128],max:[128,128,128]}),/query capacity/);assert.deepEqual(await hashes(d),before);
 console.log(JSON.stringify({queries:192,rows,probes,scanProbes,indexBytes:a.summary().indexBytes,seamProbes:8}));
}));
test('empty state, signed endpoints, limit, immutable inputs and stale or corrupt checkpoint refusal',()=>dirs(async d=>{
 const j=await createJournal(cfg(d)),empty=await j.exportCheckpoint(genesis()),e=await openIndexedView(cfg(d),empty.bytes,genesis());assert.deepEqual(e.query({min:[-128,-128,-128],max:[128,128,128]}).voxels,[]);
 const f=encode({seq:1,width:4,height:1,fx:1,fy:1,cx:1,cy:0,cell:1,pose:[1,0,0,-127,0,1,0,127,0,0,1,-1],depth:[1,0,1,1]}),one=await j.append(f,await digest(f),genesis()),cp=await j.exportCheckpoint(one.head);
 const input=cp.bytes.slice(),h={...one.head},pending=openIndexedView(cfg(d),input,h);input.fill(0);h.tag='f'.repeat(64);const a=await pending,q={min:[-128,127,0],max:[-124,128,1]},expected=[[-128,127,0,1],[-126,127,0,1],[-125,127,0,1]];
 assert.deepEqual(a.query(q).voxels,expected);assert.throws(()=>a.query({...q,limit:2}),/query capacity/);assert.throws(()=>a.query({min:[0,,0],max:[1,1,1]}),/query bounds/);const out=a.query(q);out.voxels[0][3]=9;assert.deepEqual(a.query(q).voxels,expected);
 const bad=cp.bytes.slice();bad[88]^=1;await assert.rejects(openIndexedView(cfg(d),bad,one.head));await assert.rejects(openIndexedView(cfg(d),cp.bytes,{...one.head,tag:'f'.repeat(64)}),/head mismatch/);
 const next=plane(2);await j.append(next,await digest(next),one.head);await assert.rejects(openIndexedView(cfg(d),cp.bytes,one.head),/length/);assert.deepEqual(a.query(q).voxels,expected);
}));
