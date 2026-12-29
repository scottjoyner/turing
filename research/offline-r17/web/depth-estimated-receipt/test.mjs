import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile,mkdtemp,mkdir,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sourceDigests,buildEstimatedFrame,verifyEstimatedFrame,appendEstimatedFrame} from './receipt.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(55),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const camera=[[0,0,0],[1,0,0],[0,1,0],[0,0,1],[1,2,3],[-2,1,2]];
const trans=[[.123,.321,.456],[.373,.321,.456],[.123,.571,.456]];
async function fixture(seq){
 let seed=550400+seq;const rnd=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};
 const left=Uint8Array.from({length:4096},rnd),right=new Uint8Array(4096);for(let y=0;y<64;y++)for(let x=0;x<60;x++)right[64*y+x]=left[64*y+x+4];
 const t=trans[seq-1],world=camera.map(([x,y,z])=>[-y+t[0],x+t[1],z+t[2]]);
 const input={seq,left,right,camera:structuredClone(camera),world,calibration:{fx:64,fy:64,cx:31.5,cy:31.5,cell:.125,baseline:.125}};
 return {...input,pins:await sourceDigests(input)};
}
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r55d-'));try{const j=join(root,'journal'),d=join(root,'checkpoint');await mkdir(j,{mode:0o700});await mkdir(d,{mode:0o700});const journal={dir:j,moduleBytes,moduleHash,key,stream:'r55d-synthetic'};await fn({journal,dir:d});}finally{await rm(root,{recursive:true,force:true});}}
test('receipt deterministic; source, calibration, policy and trusted digest bound',async()=>{
 const f=await fixture(1),a=await buildEstimatedFrame(f);assert.deepEqual(await verifyEstimatedFrame(f,a.receiptHash),a);assert.equal(a.receipt.wireHash,await digest(a.bytes));assert.equal(a.receipt.accepted,2400);
 const bad={...f,left:f.left.slice()};bad.left[100]^=1;await assert.rejects(verifyEstimatedFrame(bad,a.receiptHash),/source pin/);
 const moved={...f,world:structuredClone(f.world)};moved.world[0][0]+=.1;await assert.rejects(verifyEstimatedFrame(moved,a.receiptHash),/source pin/);
 await assert.rejects(verifyEstimatedFrame({...f,calibration:{...f.calibration,baseline:.25}},a.receiptHash),/receipt mismatch/);
 await assert.rejects(verifyEstimatedFrame({...f,minAccepted:1025},a.receiptHash),/receipt mismatch/);
 await assert.rejects(verifyEstimatedFrame(f,'f'.repeat(64)),/receipt mismatch/);
 const copy=await fixture(1),p=verifyEstimatedFrame(copy,a.receiptHash);copy.left.fill(0);copy.world[0][0]=99;copy.calibration.fx=10;assert.deepEqual(await p,a);
});
test('three source-bound estimated frames fuse through real checkpoint-backed world and cold replay',()=>dirs(async c=>{
 const store=await createStore(c),oracle=new Map(),receipts=[];let h=genesis(),samples=0;await store.materialize(h);
 for(let i=1;i<=3;i++){const f=await fixture(i),a=await buildEstimatedFrame(f),r=await appendEstimatedFrame(await createStore(c),f,a.receiptHash,h);assert.equal(r.receiptHash,a.receiptHash);assert.equal(r.projectedSamples,4096);h=r.head;receipts.push(r.receiptHash);
  const depth=parse(a.bytes).depth,t=trans[i-1];for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(depth[64*y+x]){assert.equal(depth[64*y+x],2);const k=[Math.floor((-(y-31.5)/32+t[0])/.125),Math.floor(((x-31.5)/32+t[1])/.125),Math.floor((2+t[2])/.125)].join(',');oracle.set(k,(oracle.get(k)||0)+1);samples++;}
 }
 const cold=await createStore(c),state=await cold.recover(h),ref=await (await createJournal(c.journal)).recover(h),view=await cold.view(h);
 assert.deepEqual(state,ref);assert.equal(state.state.observations,samples);assert.equal(state.state.occupied,oracle.size);assert.equal(view.metrics().projectedSamples,0);const q=view.query({min:[-128,-128,-128],max:[128,128,128]});assert.deepEqual(q.voxels,[...oracle].map(([k,n])=>[...k.split(',').map(Number),n]).sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]));
 assert.equal(new Set(receipts).size,3);assert.equal((await readdir(c.dir)).length,4);
 console.log(JSON.stringify({frames:3,receipts:3,observations:samples,occupied:oracle.size,persistedCheckpoints:4,projectionParity:true}));
}));
test('uncertain depth, inconsistent pose and wrong trusted receipt fail before persistence',()=>dirs(async c=>{
 const store=await createStore(c),h=genesis();await store.materialize(h);
 const f=await fixture(1),a=await buildEstimatedFrame(f),flat={...f,left:new Uint8Array(4096),right:new Uint8Array(4096)};flat.pins=await sourceDigests(flat);await assert.rejects(appendEstimatedFrame(store,flat,a.receiptHash,h),/depth coverage/);
 const bad={...f,world:structuredClone(f.world)};bad.world[0][0]+=.5;bad.pins=await sourceDigests(bad);await assert.rejects(appendEstimatedFrame(store,bad,a.receiptHash,h),/pose residual/);
 await assert.rejects(appendEstimatedFrame(store,f,'f'.repeat(64),h),/receipt mismatch/);assert.equal((await readdir(c.journal.dir)).length,0);assert.equal((await readdir(c.dir)).length,1);
}));
