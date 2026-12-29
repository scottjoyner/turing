import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {dirs,op,input,key,genesis,moduleBytes,moduleHash} from './fixture.mjs';
import {publishLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {openSelectedMesh} from './consumer.mjs';
import {createJournal} from '../depth-large/journal.mjs';
async function setup(c,root){
 const h=genesis(),a=await op(c,h,true),p=await a.select(await input(h),h,h),r=await a.commit(p.objectDigest,p.intent),dir=join(root,'catalog');await mkdir(dir,{mode:0o700});
 const ck=await key(159),part={id:'a',tile:[0,0,0],stream:c.journal.stream,moduleHash,maxChunks:128,head:r.head},locators=[{id:'a',dir:c.journal.dir,checkpointDir:c.dir,key:c.journal.key,moduleBytes}];
 const catalog={dir,key:ck,stream:'r55d3-catalog',cell:.125,partitions:[part],locators};catalog.expectedHead=await publishLargeCatalog(catalog);
 const pins=[{id:'a',selection:r.completion,frame:r.head,objectDigest:p.objectDigest,config:c}];return {a,r,catalog,pins};
}
const b={min:[-8,-8,15],max:[8,8,18]};
const dirs6=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
test('selected spatial mesh matches independent analytic occupied surface and detached reuse',()=>dirs(async(c,root)=>{
 const {catalog,pins,r}=await setup(c,root),s=await openSelectedMesh({catalog,partitions:pins}),t=performance.now(),first=await s.mesh(b),cold=performance.now()-t;
 // For disparity 4 and identity pose the exact accepted pixels form x=[14,54),
 // y=[2,62); derive occupancy independently from the fixed stereo fixture.
 const occupied=new Set();for(let y=2;y<62;y++)for(let x=14;x<54;x++)occupied.add([Math.floor((2*x-63)/8),Math.floor((2*y-63)/8),16].join(','));
 const faces=[];for(const k of occupied){const p=k.split(',').map(Number);if(p.some((x,i)=>x<b.min[i]||x>=b.max[i]))continue;for(let d=0;d<6;d++)if(!occupied.has(p.map((x,i)=>x+dirs6[d][i]).join(',')))faces.push([...p,d]);}
 faces.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3]);assert.deepEqual(Array.from(first.faceRows),faces.flat());
 assert.equal(first.receipt.partitions[0].objectDigest,pins[0].objectDigest);assert.equal(first.receipt.partitions[0].stateHash,r.state.stateHash);
 const original=first.vertices.slice();first.vertices.fill(0);first.faceRows.fill(0);const t2=performance.now(),second=await s.mesh(b),warm=performance.now()-t2;assert.deepEqual(second.vertices,original);assert.deepEqual(Array.from(second.faceRows),faces.flat());assert.equal(second.receiptDigest,first.receiptDigest);assert.equal(second.reuse.meshBuilds,0);
 console.log(JSON.stringify({faces:faces.length,vertices:second.metrics.vertices,triangles:second.metrics.triangles,coldMs:cold,warmMs:warm,geometryBuilds:[1,0],authorityInspections:second.reuse.authorityInspections}));
}));
test('wrong object and stale or pending authority refuse even on cache hit',()=>dirs(async(c,root)=>{
 const {a,r,catalog,pins}=await setup(c,root);await assert.rejects(openSelectedMesh({catalog,partitions:[{...pins[0],objectDigest:'f'.repeat(64)}]}),/provenance/);
 const s=await openSelectedMesh({catalog,partitions:pins});await s.mesh(b);const p=await a.select(await input(r.head),r.completion,r.head);await assert.rejects(s.mesh(b),/provenance/);await a.commit(p.objectDigest,p.intent);await assert.rejects(s.mesh(b),/provenance/);
}));
test('nonintersecting partition provenance is checked on cached geometry reuse',()=>dirs(async(c,root)=>{
 const {catalog,pins}=await setup(c,root),other=join(root,'other');await mkdir(other,{mode:0o700});const cc={control:{dir:join(other,'a'),key:await key(160),stream:'r55d3-other-control'},evidenceDir:join(other,'e'),dir:join(other,'c'),journal:{...c.journal,dir:join(other,'j'),key:await key(161),stream:'r55d3-other-journal'}};
 for(const d of [cc.control.dir,cc.evidenceDir,cc.dir,cc.journal.dir])await mkdir(d,{mode:0o700});const h=genesis(),a=await op(cc,h,true),p=await a.select(await input(h),h,h),r=await a.commit(p.objectDigest,p.intent),dir=join(root,'catalog-two');await mkdir(dir,{mode:0o700});
 const cat={...catalog,dir,stream:'r55d3-two',partitions:[...catalog.partitions,{id:'b',tile:[1,0,0],stream:cc.journal.stream,moduleHash,maxChunks:128,head:r.head}],locators:[...catalog.locators,{id:'b',dir:cc.journal.dir,checkpointDir:cc.dir,key:cc.journal.key,moduleBytes}]};cat.expectedHead=await publishLargeCatalog(cat);const ps=[...pins,{id:'b',selection:r.completion,frame:r.head,objectDigest:p.objectDigest,config:cc}];
 await assert.rejects(openSelectedMesh({catalog:cat,partitions:pins}),/coverage/);const s=await openSelectedMesh({catalog:cat,partitions:ps}),first=await s.mesh(b),second=await s.mesh(b);assert.equal(first.receipt.partitions.length,2);assert.equal(second.reuse.authorityInspections,4);assert.equal(second.reuse.meshBuilds,0);assert.deepEqual(first.faceRows,second.faceRows);
 await a.select(await input(r.head),r.completion,r.head);await assert.rejects(s.mesh(b),/provenance/);
}));
