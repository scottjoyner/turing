import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publishCatalog,openCatalog} from './catalog.mjs';
import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {createJournal} from '../depth-chunk-cache/journal.mjs';
import {createJournal as fullJournal} from '../depth-chunk-journal/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r48-'));try{const dir=join(root,'catalog');await mkdir(dir,{mode:0o700});await fn(root,{dir,key:await key(80),stream:'catalog-r48',cell:1,partitions:[],locators:[]});}finally{await rm(root,{recursive:true,force:true});}}
async function add(root,c,id,tile,frames){const dir=join(root,id),k=await key(81+c.partitions.length);await mkdir(dir,{mode:0o700});const config={...args(dir),key:k,stream:'tile-'+id},j=await createJournal(config);let h=genesis(),state;for(const b of frames){state=await j.append(b,await digest(b),h);h=state.head;}const p={id,tile,stream:config.stream,moduleHash:config.moduleHash,maxChunks:64,head:h};c.partitions.push(p);c.locators.push({id,dir,key:k});return {config,state,p};}
const grid=i=>frame(i,0,{width:64,height:64,fx:1,fy:1,cx:31.5,cy:31.5,depth:new Array(4096).fill(1)});
const dense=i=>frame(i,0,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)});
const at=(i,x,cell=1)=>frame(i,x,{width:1,cx:0,depth:[1],cell});
test('four persistent tiles exceed original frame, chunk and observation limits',()=>dirs(async(root,c)=>{
 const a=await add(root,c,'a',[-1,0,0],[grid(1)]),b=await add(root,c,'b',[0,0,0],[grid(1)]),d=await add(root,c,'d',[1,0,0],Array.from({length:16},(_,i)=>dense(i+1))),e=await add(root,c,'e',[2,0,0],Array.from({length:16},(_,i)=>dense(i+1)));
 const h=await publishCatalog(c),world=await openCatalog({...c,expectedHead:h}),summary=await world.summarize();assert.deepEqual([summary.frames,summary.observations,summary.occupiedChunks,summary.occupiedVoxels],[34,139264,130,8194]);
 for(const x of [a,b,d,e])assert.deepEqual(await (await fullJournal(x.config)).recover(x.p.head),x.state);
 const q=await world.query({min:[255,-1,0],max:[513,1,2]});assert.deepEqual(q.voxels,[[256,0,1,65536],[512,0,1,65536]]);assert.equal(q.verifiedPartitions,2);const manifest=world.manifest();manifest.partitions[0].tile[0]=7;assert.deepEqual(await world.summarize(),summary);await assert.rejects(world.query({min:[-2176,-2176,-2176],max:[2176,2176,2176],limit:4096}),/query capacity/);await assert.rejects(publishCatalog(c),/EEXIST/);assert.deepEqual(await (await openCatalog({...c,expectedHead:h})).summarize(),summary);console.log(JSON.stringify({partitions:4,frames:summary.frames,observations:summary.observations,chunks:summary.occupiedChunks,voxels:summary.occupiedVoxels}));
}));
test('global half-open seam query selects adjacent signed tiles exactly once',()=>dirs(async(root,c)=>{
 await add(root,c,'left',[0,0,0],[at(1,127)]);await add(root,c,'right',[1,0,0],[at(1,-128)]);const h=await publishCatalog(c),w=await openCatalog({...c,expectedHead:h});assert.deepEqual(await w.query({min:[127,0,1],max:[129,1,2]}),{head:h,verifiedPartitions:2,voxels:[[127,0,1,1],[128,0,1,1]]});assert.deepEqual((await w.query({min:[128,0,1],max:[129,1,2]})).voxels,[[128,0,1,1]]);assert.equal((await w.query({min:[128,0,1],max:[129,1,2]})).verifiedPartitions,1);await assert.rejects(w.query({min:[0,0,0],max:[0,1,1]}),/query bounds/);
}));
test('reject inconsistent physical cell, duplicate partition, key and directory aliases before publication',()=>dirs(async(root,c)=>{
 await add(root,c,'a',[0,0,0],[at(1,0)]);await add(root,c,'b',[1,0,0],[at(1,0,2)]);await assert.rejects(publishCatalog(c),/partition cell mismatch/);assert.deepEqual(await readdir(c.dir),[]);await assert.rejects(publishCatalog({...c,partitions:[c.partitions[0],{...c.partitions[1],tile:[0,0,0]}]}),/duplicate partition/);await assert.rejects(publishCatalog({...c,locators:[c.locators[0],{...c.locators[1],dir:c.locators[0].dir}]}),/distinct directories/);await assert.rejects(publishCatalog({...c,locators:[c.locators[0],{...c.locators[1],key:c.locators[0].key}]}),/distinct partition binding/);await assert.rejects(publishCatalog({...c,partitions:Array(9).fill(c.partitions[0])}),/partition budget/);
}));
test('receipt pin, manifest tamper, partition tamper and stale exact heads fail closed',()=>dirs(async(root,c)=>{
 const a=await add(root,c,'a',[0,0,0],[at(1,0)]),b=await add(root,c,'b',[1,0,0],[at(1,0)]),h=await publishCatalog(c),w=await openCatalog({...c,expectedHead:h}),p=join(c.dir,'catalog.json'),raw=await readFile(p,'utf8'),v=JSON.parse(raw);v.manifest.partitions[0].tile=[-1,0,0];await writeFile(p,JSON.stringify(v));await assert.rejects(openCatalog({...c,expectedHead:h}),/catalog binding/);await writeFile(p,raw);await assert.rejects(openCatalog({...c,expectedHead:{seq:1,tag:'f'.repeat(64)}}),/head mismatch/);
 const obj=join(b.config.dir,'obj-'+b.state.indexHash),old=await readFile(obj);await writeFile(obj,Buffer.concat([old,Buffer.from(' ')]));await assert.rejects(w.summarize(),/object digest/);assert.deepEqual((await w.query({min:[0,0,1],max:[1,1,2]})).voxels,[[0,0,1,1]]);await writeFile(obj,old);const j=await createJournal(a.config),f=at(2,0);await j.append(f,await digest(f),a.p.head);await assert.rejects(w.summarize(),/length/);await assert.rejects(w.query({min:[0,0,1],max:[1,1,2]}),/length/);
}));
