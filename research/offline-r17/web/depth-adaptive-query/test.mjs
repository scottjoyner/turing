import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {openAdaptiveView} from './selector.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(126),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const plane=i=>encode({seq:i,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,i-2],depth:Array(4096).fill(1)});
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r52a-'));try{const dir=join(root,'journal'),checkpointDir=join(root,'checkpoint');await mkdir(dir,{mode:0o700});await mkdir(checkpointDir,{mode:0o700});const journal={dir,key,stream:'r52a-query',moduleBytes,moduleHash},store=await createStore({journal,dir:checkpointDir});await store.materialize(genesis());await fn({journal,checkpointDir,store});}finally{await rm(root,{recursive:true,force:true});}}
async function hashes(d){return Promise.all((await readdir(d)).sort().map(async n=>[n,await digest(await readFile(join(d,n)))]));}
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
const oracle=(rows,{min,max})=>rows.filter(p=>p.slice(0,3).every((x,i)=>x>=min[i]&&x<max[i])).sort(order);
test('seeded holdout compares both strategies and auto against independent full replay',()=>dirs(async c=>{
 let h=genesis();const w=await createWorld(moduleBytes,moduleHash);
 for(let i=1;i<=16;i++){const b=plane(i),d=await digest(b);h=(await c.store.append(b,d,h)).head;await w.append(b,d);}
 const before=await hashes(c.journal.dir),cp=await hashes(c.checkpointDir),a=await openAdaptiveView({...c,head:h}),rows=w.voxels();assert.equal(rows.length,65536);assert.deepEqual(a.summary().state,w.snapshot());
 let seed=5201;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 const regions=[];for(let i=0;i<128;i++){const min=[rand(100)-50,rand(100)-50,rand(24)-4],side=i%2===0?1+rand(3):5+rand(8);regions.push({min,max:min.map(x=>x+side)});}
 const totals={auto:0,point:0,clip:0},times={auto:0,point:0,clip:0},selected={point:0,clip:0};let comparisons=0;
 for(const b of regions){const expected=oracle(rows,b);for(const strategy of ['auto','point','clip']){const t=performance.now(),r=a.query({...b,strategy});times[strategy]+=performance.now()-t;assert.deepEqual(r.voxels,expected);assert.equal(r.stateHash,w.snapshot().stateHash);assert.deepEqual(r.head,h);assert.equal(r.work.projectedSamples,0);totals[strategy]+=r.work.weightedUnits;if(strategy==='auto'){selected[r.strategy]++;comparisons+=expected.length;}}}
 assert.ok(selected.point>0&&selected.clip>0);assert.ok(totals.auto<=totals.clip);assert.ok(totals.auto<=totals.point);
 assert.deepEqual(await hashes(c.journal.dir),before);assert.deepEqual(await hashes(c.checkpointDir),cp);
 console.log(JSON.stringify({queries:regions.length,comparisons,selected,weightedUnits:totals,queryMs:times,occupied:rows.length}));
}));
test('empty, boundary and bounded refusal preserve exact outputs',()=>dirs(async c=>{
 const a=await openAdaptiveView({...c,head:genesis()});assert.equal(a.query({min:[-128,-128,-128],max:[128,128,128]}).strategy,'clip');assert.deepEqual(a.query({min:[-128,-128,-128],max:[128,128,128]}).voxels,[]);
 await assert.rejects(async()=>a.query({min:[-128,-128,-128],max:[128,128,128],strategy:'point'}),/point budget/);
 for(const b of [{min:[0,,0],max:[1,1,1]},{min:[0,0,0],max:[0,1,1]},{min:[-129,0,0],max:[1,1,1]},{min:[0,0,0],max:[1,1,1],strategy:'bad'}])assert.throws(()=>a.query(b),/query bounds/);
 const f=plane(1),one=await c.store.append(f,await digest(f),genesis()),v=await openAdaptiveView({...c,head:one.head});for(const strategy of ['point','clip','auto'])assert.throws(()=>v.query({min:[-1,-1,0],max:[1,1,1],limit:1,strategy}),/query capacity/);
 const q=v.query({min:[-128,-128,-128],max:[-127,-127,-127]});assert.deepEqual(q.voxels,[]);assert.equal(q.strategy,'point');
}));
test('immutable view retains pinned state and caller results are detached',()=>dirs(async c=>{
 const f=plane(1),one=await c.store.append(f,await digest(f),genesis()),head={...one.head},a=await openAdaptiveView({...c,head}),b={min:[0,0,0],max:[1,1,2]},first=a.query(b);
 head.tag='f'.repeat(64);first.head.tag='f'.repeat(64);first.voxels[0][3]=99;const s=a.summary();s.state.accepted[0]=0;
 assert.deepEqual(a.query(b).voxels,[[0,0,0,1]]);assert.deepEqual(a.summary().state,one.state);
 const next=plane(2),two=await c.store.append(next,await digest(next),one.head);assert.deepEqual(a.query(b).voxels,[[0,0,0,1]]);
 await assert.rejects(openAdaptiveView({...c,head:one.head}),/journal length/);
 const z=await openAdaptiveView({...c,head:two.head});assert.deepEqual(z.query(b).voxels,[[0,0,0,1],[0,0,1,1]]);
}));
