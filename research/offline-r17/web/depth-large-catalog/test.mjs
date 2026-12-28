import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publishLargeCatalog,openLargeCatalog} from './catalog.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r51c-'));try{const dir=join(root,'catalog');await mkdir(dir,{mode:0o700});await fn(root,{dir,key:await key(110),stream:'r51c-catalog',cell:1,partitions:[],locators:[]});}finally{await rm(root,{recursive:true,force:true});}}
const plane=i=>encode({seq:i,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,i-2],depth:Array(4096).fill(1)});
const point=(seq,x,cell=1)=>encode({seq,width:1,height:1,fx:1,fy:1,cx:0,cy:0,cell,pose:[1,0,0,x*cell,0,1,0,0,0,0,1,0],depth:[cell]});
async function add(root,c,id,tile,frames){
 const dir=join(root,id),checkpointDir=join(root,id+'-cp');for(const p of [dir,checkpointDir])await mkdir(p,{mode:0o700});
 const k=await key(111+c.partitions.length),journal={dir,key:k,stream:'r51c-'+id,moduleBytes,moduleHash,maxChunks:128},s=await createStore({journal,dir:checkpointDir});let h=genesis(),last=await s.materialize(h);
 for(const b of frames){last=await s.append(b,await digest(b),h);h=last.head;}
 c.partitions.push({id,tile,stream:journal.stream,moduleHash,maxChunks:128,head:h});c.locators.push({id,dir,checkpointDir,key:k,moduleBytes});return {journal,s,last};
}
async function hashes(c){const out=[];for(const d of [c.dir,...c.locators.flatMap(l=>[l.dir,l.checkpointDir])])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
test('two full 128-chunk partitions restore exact global head vector and selective regions',()=>dirs(async(root,c)=>{
 const frames=Array.from({length:16},(_,i)=>plane(i+1)),a=await add(root,c,'a',[0,0,0],frames),b=await add(root,c,'b',[1,0,0],frames);
 const h=await publishLargeCatalog(c),w=await openLargeCatalog({...c,expectedHead:h}),before=await hashes(c),s=await w.summarize();
 assert.deepEqual([s.frames,s.observations,s.occupiedVoxels,s.occupiedChunks,s.checkpointPayloadBytes],[32,131072,131072,256,525480]);assert.deepEqual(s.partitions.map(p=>p.head),[a.last.head,b.last.head]);
 for(const [i,x] of [a,b].entries()){const r=await (await createJournal(x.journal)).recover(x.last.head);assert.equal(r.state.stateHash,s.partitions[i].stateHash);}
 const q=await w.query({min:[-1,-1,7],max:[1,1,9]});assert.equal(q.verifiedPartitions,1);assert.equal(q.voxels.length,8);assert.equal(q.scannedCounters,8);assert.equal(q.projectedSamples,0);
 const q2=await w.query({min:[255,-1,7],max:[257,1,9]});assert.equal(q2.voxels.length,8);assert.equal(q2.scannedCounters,8);assert.equal(q2.projectedSamples,0);assert.deepEqual(q2.voxels,q.voxels.map(([x,y,z,n])=>[x+256,y,z,n]));
 await assert.rejects(w.query({min:[-128,-128,-128],max:[384,128,128]}),/query capacity/);
 const m=w.manifest();m.partitions[0].head.tag='f'.repeat(64);assert.deepEqual(await w.summarize(),s);assert.deepEqual(await hashes(c),before);
 console.log(JSON.stringify({partitions:2,frames:s.frames,observations:s.observations,chunks:s.occupiedChunks,voxels:s.occupiedVoxels,checkpointPayloadBytes:s.checkpointPayloadBytes,selectiveCounters:q.scannedCounters,projectedSamples:q.projectedSamples}));
}));
test('half-open seam, global limit and signed coordinates',()=>dirs(async(root,c)=>{
 await add(root,c,'left',[-1,0,0],[point(1,127)]);await add(root,c,'right',[0,0,0],[point(1,-128)]);const h=await publishLargeCatalog(c),w=await openLargeCatalog({...c,expectedHead:h}),q=await w.query({min:[-129,0,1],max:[-127,1,2]});
 assert.deepEqual(q.voxels,[[-129,0,1,1],[-128,0,1,1]]);assert.equal(q.verifiedPartitions,2);assert.equal(q.scannedCounters,2);assert.equal(q.projectedSamples,0);
 assert.deepEqual((await w.query({min:[-128,0,1],max:[-127,1,2]})).voxels,[[-128,0,1,1]]);
 await assert.rejects(w.query({min:[-129,0,1],max:[-127,1,2],limit:1}),/query capacity/);await assert.rejects(w.query({min:[0,,0],max:[1,1,1]}),/query bounds/);
}));
test('wrong receipt, checkpoint corruption and stale partition head refuse; unrelated tile remains selective',()=>dirs(async(root,c)=>{
 const a=await add(root,c,'a',[0,0,0],[point(1,0)]),b=await add(root,c,'b',[1,0,0],[point(1,0)]),h=await publishLargeCatalog(c),w=await openLargeCatalog({...c,expectedHead:h});
 await assert.rejects(openLargeCatalog({...c,expectedHead:{seq:1,tag:'f'.repeat(64)}}),/head mismatch/);
 const p=join(c.locators[1].checkpointDir,'checkpoint-01-'+b.last.head.tag+'.bin'),raw=await readFile(p),bad=Buffer.from(raw);bad[88]^=1;await writeFile(p,bad);
 await assert.rejects(w.summarize(),/conservation|commitment|checkpoint|observation/);assert.deepEqual((await w.query({min:[0,0,1],max:[1,1,2]})).voxels,[[0,0,1,1]]);
 await writeFile(p,raw);const f=point(2,0);await a.s.append(f,await digest(f),a.last.head);await assert.rejects(w.summarize(),/journal length/);
}));
test('cell, storage alias, capacity and replaced directory checks',()=>dirs(async(root,c)=>{
 await add(root,c,'a',[0,0,0],[point(1,0)]);await add(root,c,'b',[1,0,0],[point(1,0,2)]);
 await assert.rejects(publishLargeCatalog(c),/partition cell mismatch/);assert.deepEqual(await readdir(c.dir),[]);
 await assert.rejects(publishLargeCatalog({...c,locators:[c.locators[0],{...c.locators[1],checkpointDir:c.locators[0].dir}]}),/distinct directories/);
 await assert.rejects(publishLargeCatalog({...c,partitions:[{...c.partitions[0],maxChunks:129},c.partitions[1]]}),/partition contract/);
 const single={...c,partitions:[c.partitions[0]],locators:[c.locators[0]]},h=await publishLargeCatalog(single),w=await openLargeCatalog({...single,expectedHead:h});
 await rename(c.locators[0].checkpointDir,c.locators[0].checkpointDir+'-old');await mkdir(c.locators[0].checkpointDir,{mode:0o700});await assert.rejects(w.summarize(),/partition identity changed/);
}));
