import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openCatalogSuccessorAuthority} from './authority.mjs';
import {build,control,sample} from './fixture.mjs';
import {openCatalog,publishCatalog} from '../depth-world-catalog/catalog.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r51b-'));try{await mkdir(control(root).dir,{mode:0o700});await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
const start=(root,c)=>openCatalogSuccessorAuthority({catalog:c,control:control(root),minimumGeneration:genesis(),initialize:true});
const reopen=(root,c,g)=>openCatalogSuccessorAuthority({catalog:c,control:control(root),minimumGeneration:g});
async function hashes(c){const out=[];for(const d of [c.dir,...c.locators.map(l=>l.dir)])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
const base=root=>build(root,'old',null,[[sample(1,127)],[sample(1,-128)]]);
const extend=(root,c)=>build(root,'new',c,[[sample(2,127)],[sample(2,-128),sample(3,-127)]]);
test('uneven authenticated head advances and relocation preserve every prior snapshot',()=>dirs(async root=>{
 const c=await base(root),a=await start(root,c),g=a.generation(),before=await hashes(c),d=await extend(root,c),db=await hashes(d),b1=await a.handoff(d);assert.equal(b1.generation.seq,2);assert.deepEqual(b1.head,d.expectedHead);assert.notDeepEqual(b1.head,c.expectedHead);
 const b=await reopen(root,d,b1.generation);assert.deepEqual(await b.summarize(),await (await openCatalog(d)).summarize());assert.equal((await b.summarize()).frames,5);assert.deepEqual((await b.query({min:[127,0,1],max:[130,1,2]})).voxels,[[127,0,1,2],[128,0,1,2],[129,0,1,1]]);
 const e=await build(root,'third',d,[[],[sample(4,-127)]]),b2=await b.handoff(e),z=await reopen(root,e,b2.generation);assert.equal((await z.summarize()).frames,6);assert.equal(b2.generation.seq,3);assert.deepEqual((await z.query({min:[127,0,1],max:[130,1,2]})).voxels,[[127,0,1,2],[128,0,1,2],[129,0,1,2]]);
 await assert.rejects(a.summarize(),/stale generation/);await assert.rejects(b.summarize(),/stale generation/);assert.deepEqual(a.generation(),g);assert.deepEqual(a.minimumGeneration(),b2.generation);assert.deepEqual(await hashes(c),before);assert.deepEqual(await hashes(d),db);
 await assert.rejects(reopen(root,d,b2.generation),/stale generation/);console.log(JSON.stringify({generations:3,partitionHeads:[2,4],frames:6,sourceSnapshotsUnchanged:2}));
}));
test('authenticated shorter, same-height fork, longer fork and corrupt successor refuse before publication',()=>dirs(async root=>{
 const c=await base(root),d=await extend(root,c),a=await start(root,d),g=a.generation(),before=await hashes(d);
 const shorter=await build(root,'shorter',c,[[],[]]);await assert.rejects(a.handoff(shorter),/partition head regression/);
 const equalFork=await build(root,'equal',null,[[sample(1,126),sample(2,127)],[sample(1,-128),sample(2,-128),sample(3,-127)]]);await assert.rejects(a.handoff(equalFork),/partition head fork/);
 const longerFork=await build(root,'longer',null,[[sample(1,126),sample(2,127),sample(3,127)],[sample(1,-128),sample(2,-128),sample(3,-127)]]);await assert.rejects(a.handoff(longerFork),/partition history fork/);
 const bad=await build(root,'bad',d,[[sample(3,127)],[]]),file=join(bad.locators[0].dir,(await readdir(bad.locators[0].dir)).find(n=>n.startsWith('obj-'))),raw=await readFile(file);await writeFile(file,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(a.handoff(bad),/object digest/);await writeFile(file,raw);
 assert.deepEqual(a.minimumGeneration(),g);assert.deepEqual(await hashes(d),before);assert.equal((await a.summarize()).frames,5);assert.deepEqual((await readdir(control(root).dir)).filter(n=>n.startsWith('generation-')),['generation-01.json']);
 const out=await a.handoff(bad);assert.equal((await (await reopen(root,bad,out.generation)).summarize()).frames,6);
}));
for(const stage of ['before-link','after-link','after-sync'])test('actual catalog successor SIGKILL at '+stage,()=>dirs(async root=>{
 const c=await base(root),a=await start(root,c),g=a.generation(),d=await extend(root,c),before=await hashes(c),nextBefore=await hashes(d);
 const child=fork(new URL('./fixture.mjs',import.meta.url),[root,JSON.stringify(c.expectedHead),JSON.stringify(d.expectedHead),JSON.stringify(g),stage],{stdio:['ignore','ignore','inherit','ipc']}),exit=once(child,'exit');let timer;
 try{assert.equal(await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),15000);})]),stage);await assert.rejects(a.summarize(),/authority busy/);}
 finally{clearTimeout(timer);child.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);
 let next;if(stage==='before-link'){assert.equal((await a.summarize()).frames,2);assert.deepEqual(a.minimumGeneration(),g);next=(await a.handoff(d)).generation;}else{await assert.rejects(a.summarize(),/stale generation/);next=a.minimumGeneration();assert.equal(next.seq,2);await assert.rejects(reopen(root,d,g),/stale generation/);}
 const z=await reopen(root,d,next);assert.equal((await z.summarize()).frames,5);assert.deepEqual(await hashes(c),before);assert.deepEqual(await hashes(d),nextBefore);
 const receipt=join(control(root).dir,'generation-02.json'),raw=await readFile(receipt);await unlink(receipt);await assert.rejects(z.summarize(),/generation below trusted minimum/);await writeFile(receipt,raw);assert.equal((await z.summarize()).frames,5);
 console.log(JSON.stringify({stage,sigkill:true,activeGeneration:next.seq,frames:5,sourceUnchanged:true}));
}));
