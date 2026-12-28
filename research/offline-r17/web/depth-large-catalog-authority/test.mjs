import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,unlink,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openLargeCatalogAuthority} from './authority.mjs';
import {build,control,plane,sample,partition} from './fixture.mjs';
import {openLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r51d-'));try{await mkdir(control(root).dir,{mode:0o700});await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
const start=(root,c)=>openLargeCatalogAuthority({catalog:c,control:control(root),minimumGeneration:genesis(),initialize:true});
const reopen=(root,c,g)=>openLargeCatalogAuthority({catalog:c,control:control(root),minimumGeneration:g});
async function hashes(c){const out=[];for(const d of [c.dir,...c.locators.flatMap(l=>[l.dir,l.checkpointDir])])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
const planes=(lo,hi)=>Array.from({length:hi-lo+1},(_,i)=>plane(lo+i));
const base=root=>build(root,'old',null,[[sample(1,127)],[sample(1,-128)]]);
const extend=(root,c)=>build(root,'new',c,[[sample(2,127)],[sample(2,-128),sample(3,-127)]]);
const cpPath=(c,i)=>join(c.locators[i].checkpointDir,'checkpoint-'+String(c.partitions[i].head.seq).padStart(2,'0')+'-'+c.partitions[i].head.tag+'.bin');
test('two full larger-world partitions advance unevenly through three coherent generations',()=>dirs(async root=>{
 const c=await build(root,'old',null,[planes(1,8),planes(1,8)]),a=await start(root,c),g=a.generation(),before=await hashes(c),d=await build(root,'new',c,[planes(9,16),[]]),db=await hashes(d),one=await a.handoff(d),b=await reopen(root,d,one.generation);
 assert.deepEqual(one.summary.partitions.map(p=>p.head.seq),[16,8]);assert.equal(one.summary.occupiedVoxels,98304);
 const e=await build(root,'final',d,[[],planes(9,16)]),two=await b.handoff(e),z=await reopen(root,e,two.generation),s=await z.summarize();
 assert.deepEqual([s.frames,s.observations,s.occupiedVoxels,s.occupiedChunks,s.checkpointPayloadBytes],[32,131072,131072,256,525480]);
 assert.equal(two.generation.seq,3);assert.deepEqual(s,await (await openLargeCatalog(e)).summarize());
 for(let i=0;i<2;i++){const r=await (await createJournal(partition(e,i))).recover(e.partitions[i].head);assert.equal(r.state.stateHash,s.partitions[i].stateHash);}
 const q=await z.query({min:[255,-1,7],max:[257,1,9]});assert.equal(q.voxels.length,8);assert.equal(q.verifiedPartitions,1);assert.equal(q.scannedCounters,8);assert.equal(q.projectedSamples,0);
 await assert.rejects(a.summarize(),/stale generation/);await assert.rejects(b.summarize(),/stale generation/);assert.deepEqual(a.generation(),g);assert.deepEqual(a.minimumGeneration(),two.generation);
 assert.deepEqual(await hashes(c),before);assert.deepEqual(await hashes(d),db);await assert.rejects(reopen(root,d,two.generation),/stale generation/);
 console.log(JSON.stringify({generations:3,headVector:[16,16],frames:s.frames,voxels:s.occupiedVoxels,chunks:s.occupiedChunks,checkpointBytes:s.checkpointPayloadBytes,selectiveCounters:q.scannedCounters,retiredSnapshots:2}));
}));
test('shorter history, signed fork, corrupt checkpoint and storage alias refuse without publication',()=>dirs(async root=>{
 const c=await base(root),d=await extend(root,c),a=await start(root,d),g=a.generation(),before=await hashes(d);
 const shorter=await build(root,'shorter',c,[[],[]]);await assert.rejects(a.handoff(shorter),/partition head regression/);
 const fork=await build(root,'fork',null,[[sample(1,126),sample(2,127),sample(3,127)],[sample(1,-128),sample(2,-128),sample(3,-127)]]);await assert.rejects(a.handoff(fork),/partition history fork/);
 const n=await build(root,'next',d,[[sample(3,127)],[]]),p=cpPath(n,0),raw=await readFile(p),bad=Buffer.from(raw);bad[88]^=1;await writeFile(p,bad);await assert.rejects(a.handoff(n),/conservation|commitment|checkpoint|observation/);await writeFile(p,raw);
 await assert.rejects(a.handoff({...n,locators:[n.locators[0],{...n.locators[1],checkpointDir:n.locators[0].dir}]}),/distinct directories/);
 assert.deepEqual(a.minimumGeneration(),g);assert.deepEqual(await hashes(d),before);assert.deepEqual((await readdir(control(root).dir)).filter(n=>n.startsWith('generation-')),['generation-01.json']);
 const out=await a.handoff(n),z=await reopen(root,n,out.generation);assert.equal((await z.summarize()).frames,6);
 assert.deepEqual((await z.query({min:[127,0,1],max:[130,1,2]})).voxels,[[127,0,1,3],[128,0,1,2],[129,0,1,1]]);
 const cp=n.locators[1].checkpointDir;await rename(cp,cp+'-old');await mkdir(cp,{mode:0o700});await assert.rejects(z.summarize(),/storage identity changed/);
}));
for(const stage of ['before-link','after-link','after-sync'])test('actual larger-world catalog SIGKILL at '+stage,()=>dirs(async root=>{
 const c=await base(root),a=await start(root,c),g=a.generation(),d=await extend(root,c),before=await hashes(c),nextBefore=await hashes(d);
 const child=fork(new URL('./fixture.mjs',import.meta.url),[root,JSON.stringify(c.expectedHead),JSON.stringify(d.expectedHead),JSON.stringify(g),stage],{stdio:['ignore','ignore','inherit','ipc']}),exit=once(child,'exit');let timer;
 try{assert.equal(await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),15000);})]),stage);await assert.rejects(a.summarize(),/authority busy/);}
 finally{clearTimeout(timer);child.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);
 let next;if(stage==='before-link'){assert.equal((await a.summarize()).frames,2);assert.deepEqual(a.minimumGeneration(),g);next=(await a.handoff(d)).generation;}else{await assert.rejects(a.summarize(),/stale generation/);next=a.minimumGeneration();assert.equal(next.seq,2);await assert.rejects(reopen(root,d,g),/stale generation/);}
 const z=await reopen(root,d,next);assert.equal((await z.summarize()).frames,5);assert.deepEqual(await hashes(c),before);assert.deepEqual(await hashes(d),nextBefore);
 const receipt=join(control(root).dir,'generation-02.json'),raw=await readFile(receipt);await unlink(receipt);await assert.rejects(z.summarize(),/generation below trusted minimum/);await writeFile(receipt,raw);assert.equal((await z.summarize()).frames,5);
 console.log(JSON.stringify({stage,sigkill:true,activeGeneration:next.seq,frames:5,sourceAndDestinationUnchanged:true}));
}));
