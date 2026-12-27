import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openFencedStore} from './fence.mjs';
import {config} from './generation-crash.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const frame=i=>encode({seq:i,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,i-2],depth:Array(4096).fill(1)});
async function dirs(n,fn){const root=await mkdtemp(join(tmpdir(),'r50c-'));try{await mkdir(join(root,'control'),{mode:0o700});for(let i=0;i<n;i++)for(const prefix of ['j','c'])await mkdir(join(root,prefix+i),{mode:0o700});await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
const dest=(root,i)=>({journalDir:join(root,'j'+i),checkpointDir:join(root,'c'+i)});
async function copy(root,from,to){for(const n of await readdir(join(root,'j'+from)))if(/^frame-/.test(n))await copyFile(join(root,'j'+from,n),join(root,'j'+to,n));}
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
async function append(a,i,h){const b=frame(i);return a.append(b,await digest(b),h);}
test('full 128-chunk world survives four successive handoffs with retired stores unchanged',()=>dirs(5,async root=>{
 let h=genesis(),g=genesis(),a=await openFencedStore({...await config(root,0,h,g),initialize:true}),id=0,total=0;g=a.generation();
 const retired=[];let last;
 for(let i=1;i<=16;i++){
  last=await append(a,i,h);h=last.head;total+=last.projectedSamples;
  if(i%4===0){
   const from=dest(root,id),before=await hashes(from.journalDir),cp=await hashes(from.checkpointDir),old=a,oldG=g;
   const original=await createJournal((await config(root,id,h,g)).journal),oracle=await original.exportCheckpoint(h);
   await copy(root,id,id+1);const out=await a.handoff(dest(root,id+1),h);g=out.generation;assert.equal(g.seq,id+2);
   assert.deepEqual(old.generation(),oldG);assert.deepEqual(old.minimumGeneration(),g);
   retired.push({old,from,before,cp});id++;
   a=await openFencedStore(await config(root,id,h,g));assert.deepEqual((await a.recover()).state,last.state);
   const independent=await (await createJournal((await config(root,id,h,g)).journal)).exportCheckpoint(h);assert.deepEqual(independent,oracle);
   const cpFiles=await readdir(dest(root,id).checkpointDir);assert.equal(cpFiles.length,1);assert.deepEqual(new Uint8Array(await readFile(join(dest(root,id).checkpointDir,cpFiles[0]))),oracle.bytes);
   for(const r of retired){await assert.rejects(r.old.recover(),/stale generation/);assert.deepEqual(r.old.minimumGeneration(),g);assert.deepEqual(await hashes(r.from.journalDir),r.before);assert.deepEqual(await hashes(r.from.checkpointDir),r.cp);}
  }
 }
 assert.equal(last.state.chunks,128);assert.equal(last.state.occupied,65536);assert.equal(total,65536);assert.equal(g.seq,5);
 const v=await a.view();assert.deepEqual(v.query({min:[-1,-1,7],max:[1,1,9]}).voxels.length,8);assert.equal(v.metrics().projectedSamples,0);
 const current=dest(root,id),before=await hashes(current.journalDir),cp=await hashes(current.checkpointDir);
 await assert.rejects(append(a,16,h),/journal capacity/);assert.deepEqual(await hashes(current.journalDir),before);assert.deepEqual(await hashes(current.checkpointDir),cp);
 console.log(JSON.stringify({generations:g.seq,handoffs:4,frames:h.seq,chunks:last.state.chunks,voxels:last.state.occupied,projectedSamples:total,retiredStores:retired.length,checkpointBytes:262740}));
}));
for(const stage of ['before-link','after-link','after-sync'])test('actual SIGKILL at generation '+stage,()=>dirs(2,async root=>{
 let a=await openFencedStore({...await config(root,0,genesis(),genesis()),initialize:true});const g=a.generation(),one=await append(a,1,genesis()),h=one.head;
 await copy(root,0,1);const before=await hashes(dest(root,0).journalDir),cp=await hashes(dest(root,0).checkpointDir);
 const child=fork(new URL('./generation-crash.mjs',import.meta.url),[root,JSON.stringify(h),JSON.stringify(g),stage],{stdio:['ignore','ignore','inherit','ipc']}),exit=once(child,'exit');let timer;
 try{assert.equal(await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),15000);})]),stage);await assert.rejects(a.recover(),/fence busy/);}
 finally{clearTimeout(timer);child.kill('SIGKILL');}
 assert.deepEqual(await exit,[null,'SIGKILL']);
 let next;
 if(stage==='before-link'){assert.deepEqual((await a.recover()).state,one.state);assert.deepEqual(a.minimumGeneration(),g);next=(await a.handoff(dest(root,1),h)).generation;}
 else{await assert.rejects(a.recover(),/stale generation/);next=a.minimumGeneration();assert.equal(next.seq,2);await assert.rejects(openFencedStore(await config(root,1,h,g)),/stale generation/);}
 const n=await openFencedStore(await config(root,1,h,next));assert.deepEqual((await n.recover()).state,one.state);const two=await append(n,2,h);assert.equal(two.projectedSamples,4096);
 assert.deepEqual(await hashes(dest(root,0).journalDir),before);assert.deepEqual(await hashes(dest(root,0).checkpointDir),cp);
 console.log(JSON.stringify({stage,sigkill:true,sourceUnchanged:true,oldGeneration:g.seq,newGeneration:next.seq,successor:two.head.seq}));
}));
