import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,readdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openChunkAnchor,openCachedChunkAnchor,openCheckpointChunkAnchor} from './anchor.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
async function dirs(n,fn){const roots=[];try{for(let i=0;i<n;i++){const root=await mkdtemp(join(tmpdir(),'r45-'));roots.push(root);const c=config(root);await mkdir(c.journal.dir,{mode:0o700});await mkdir(c.anchor.dir,{mode:0o700});}await fn(roots.map(config),roots);}finally{await Promise.all(roots.map(r=>rm(r,{recursive:true,force:true})));}}
const add=async(j,b,h)=>j.append(b,await digest(b),h);
const start=(factory,c)=>factory({...c,minimumHead:genesis(),initialize:true});
async function identical(a,b){const names=(await readdir(a)).sort();assert.deepEqual(names,(await readdir(b)).sort());for(const n of names)assert.deepEqual(await readFile(join(a,n)),await readFile(join(b,n)));return names.length;}
async function crash(root,stage,h){const c=fork(new URL('./resume-crash.mjs',import.meta.url),[root,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']});const exit=once(c,'exit');let timer;try{assert.equal(await Promise.race([once(c,'message').then(x=>x[0]),exit.then(()=>{throw Error('child exited early');}),new Promise((_,r)=>{timer=setTimeout(()=>r(Error('timeout')),10000);})]),stage);}finally{clearTimeout(timer);c.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);}
test('cold resumed authority matches full and warm authority byte for byte',()=>dirs(3,async([a,b,c])=>{
 const full=await start(openChunkAnchor,a),warm=await start(openCachedChunkAnchor,b);assert.equal(full.metrics,undefined);let cold=await start(openCheckpointChunkAnchor,c),h=genesis(),visits=0,last;
 for(let i=1;i<=16;i++){const f=frame(i,(i%4)*8);if(i>1)cold=await openCheckpointChunkAnchor({...c,minimumHead:h});assert.equal(cold.metrics().projectedSamples,0);last=await add(cold,f,h);assert.deepEqual(last,await add(full,f,h));assert.deepEqual(last,await add(warm,f,h));visits+=cold.metrics().projectedSamples;h=last.head;assert.deepEqual(cold.minimumHead(),h);}
 const jf=await identical(a.journal.dir,c.journal.dir),af=await identical(a.anchor.dir,c.anchor.dir);assert.equal(await identical(b.journal.dir,c.journal.dir),jf);assert.equal(await identical(b.anchor.dir,c.anchor.dir),af);const reopened=await openCheckpointChunkAnchor({...c,minimumHead:h});assert.deepEqual(await reopened.recover(),last);assert.equal(reopened.metrics().projectedSamples,0);assert.equal(visits,64);assert.deepEqual(await (await openChunkAnchor({...c,minimumHead:h})).recover(),last);console.log(JSON.stringify({frames:16,journalFiles:jf,anchorFiles:af,coldProjected:visits,uncachedAppendVisits:544}));
}));
test('seven real process kills across journal and anchor publication',()=>dirs(1,async([cfg],[root])=>{
 let j=await start(openCheckpointChunkAnchor,cfg),h=genesis(),unchanged=0,adoptions=0,committed=0;
 for(const stage of ['journal:objects-synced','journal:before-link','journal:after-link','journal:after-sync','anchor:before-link','anchor:after-link','anchor:after-sync']){
  await crash(root,stage,h);j=await openCheckpointChunkAnchor({...cfg,minimumHead:h});const r=await j.recover({allowPending:true});assert.equal(j.metrics().projectedSamples,0);
  if(stage==='journal:objects-synced'||stage==='journal:before-link'){assert.equal(r.pending,false);assert.deepEqual(r.head,h);unchanged++;}
  else if(stage==='anchor:after-link'||stage==='anchor:after-sync'){assert.equal(r.pending,false);assert.equal(r.head.seq,h.seq+1);h=r.head;committed++;}
  else{assert.equal(r.pending,true);assert.deepEqual(r.anchoredHead,h);await assert.rejects(j.recover(),/length/);await assert.rejects(j.adopt(h,{...r.head,tag:'f'.repeat(64)}),/mismatch/);h=(await j.adopt(h,r.head)).head;adoptions++;}
  assert.deepEqual(j.minimumHead(),h);assert.deepEqual(await j.recover(),await (await openChunkAnchor({...cfg,minimumHead:h})).recover());
 }assert.deepEqual([unchanged,adoptions,committed,h.seq],[2,3,2,5]);console.log(JSON.stringify({sigkill:7,unchanged,adoptions,committed,finalSeq:h.seq}));
}));
test('stale CAS advances trusted floor; historical tamper and joint rollback refused',()=>dirs(1,async([cfg])=>{
 const j=await start(openCheckpointChunkAnchor,cfg),other=await openChunkAnchor({...cfg,minimumHead:genesis()}),one=await add(other,frame(1),genesis());await assert.rejects(add(j,frame(2),genesis()),/stale/);assert.deepEqual(j.minimumHead(),one.head);
 const two=await add(j,frame(2,8),one.head),p=join(cfg.journal.dir,'obj-'+one.indexHash),raw=await readFile(p);await writeFile(p,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(j.recover(),/object digest/);await writeFile(p,raw);assert.deepEqual(await j.recover(),two);
 await unlink(join(cfg.journal.dir,'frame-02.json'));await assert.rejects(j.recover(),/length/);await unlink(join(cfg.anchor.dir,'anchor-02.json'));await assert.rejects(j.recover(),/trusted minimum/);await assert.rejects(openCheckpointChunkAnchor({...cfg,minimumHead:two.head}),/trusted minimum/);
}));
test('mixed authority writers race safely and resumed world preserves widened counts',()=>dirs(1,async([cfg])=>{
 const a=await start(openCheckpointChunkAnchor,cfg),b=await openCachedChunkAnchor({...cfg,minimumHead:genesis()});const f=i=>frame(i,0,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)});const all=await Promise.allSettled([add(a,f(1),genesis()),add(b,f(1),genesis())]);assert.equal(all.filter(x=>x.status==='fulfilled').length,1);let state=await a.recover();
 for(let i=2;i<=16;i++)state=await add(a,f(i),state.head);assert.deepEqual(state.snapshot.result.voxels,[[0,0,1,65536]]);assert.deepEqual(await (await openChunkAnchor({...cfg,minimumHead:state.head})).recover(),state);assert.deepEqual(await b.recover(),state);console.log(JSON.stringify({observations:65536,frames:16,winningWriters:1}));
}));
