import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,unlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openChunkAnchor} from './anchor.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {compact} from '../depth-chunk-compaction/compact.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r41-'));try{const cfg=config(root);await mkdir(cfg.journal.dir,{mode:0o700});await mkdir(cfg.anchor.dir,{mode:0o700});await fn(cfg,root);}finally{await rm(root,{recursive:true,force:true});}}
const start=cfg=>openChunkAnchor({...cfg,minimumHead:genesis(),initialize:true});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function crash(root,stage,h){const c=fork(new URL('./crash.mjs',import.meta.url),[root,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']});const exit=once(c,'exit');let timer;try{assert.equal(await Promise.race([once(c,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,r)=>{timer=setTimeout(()=>r(Error('timeout')),10000);})]),stage);}finally{clearTimeout(timer);c.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);}
test('mandatory floor, cross-chunk append, cold recovery and configuration binding',()=>dirs(async cfg=>{
 await assert.rejects(openChunkAnchor(cfg),/invalid head/);const j=await start(cfg),one=await add(j,frame(1),genesis()),two=await add(j,frame(2,8),one.head);assert.equal(two.snapshot.result.chunks.length,3);assert.equal(two.snapshot.result.edges.length,2);assert.deepEqual(j.minimumHead(),two.head);assert.deepEqual(await (await openChunkAnchor({...cfg,minimumHead:two.head})).recover(),two);
 await assert.rejects(openChunkAnchor({...cfg,minimumHead:two.head,journal:{...cfg.journal,maxChunks:63}}),/binding/);await assert.rejects(add(j,frame(3),one.head),/stale/);const copy=j.minimumHead();copy.tag='f'.repeat(64);assert.deepEqual(j.minimumHead(),two.head);
}));
test('three real anchor SIGKILL boundaries; only unanchored successor needs adoption',()=>dirs(async(cfg,root)=>{
 let j=await start(cfg),h=genesis(),adopted=0;for(const stage of ['before-link','after-link','after-sync']){await crash(root,stage,h);j=await openChunkAnchor({...cfg,minimumHead:h});const r=await j.recover({allowPending:true});if(stage==='before-link'){assert.equal(r.pending,true);assert.deepEqual(j.minimumHead(),h);await assert.rejects(j.recover(),/length/);await assert.rejects(j.adopt(h,{...r.head,tag:'f'.repeat(64)}),/mismatch/);h=(await j.adopt(h,r.head)).head;adopted++;}else{assert.equal(r.pending,false);h=r.head;}assert.deepEqual(j.minimumHead(),h);}
 assert.equal(h.seq,3);console.log(JSON.stringify({sigkill:3,explicitAdoptions:adopted,finalSeq:h.seq}));
}));
test('authenticated chunk history and joint rollback fail closed',()=>dirs(async cfg=>{
 const j=await start(cfg),one=await add(j,frame(1),genesis()),two=await add(j,frame(2,8),one.head),p=join(cfg.journal.dir,'obj-'+one.indexHash),raw=await readFile(p);await writeFile(p,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(j.recover(),/object mismatch/);await writeFile(p,raw);await unlink(join(cfg.journal.dir,'frame-02.json'));await assert.rejects(j.recover(),/length/);await unlink(join(cfg.anchor.dir,'anchor-02.json'));await assert.rejects(j.recover(),/trusted minimum/);await assert.rejects(openChunkAnchor({...cfg,minimumHead:two.head}),/trusted minimum/);
}));
test('offline compaction retains anchor identity and permits explicit handoff',()=>dirs(async(cfg,root)=>{
 const j=await start(cfg),one=await add(j,frame(1),genesis()),two=await add(j,frame(2,8),one.head);await writeFile(join(cfg.journal.dir,'obj-'+'f'.repeat(64)),'orphan');const dst=join(root,'destination');await mkdir(dst,{mode:0o700});const result=await compact({source:cfg.journal,destinationParent:dst,trustedHead:two.head});assert.equal(result.omittedObjects,1);const next=await openChunkAnchor({...cfg,journal:{...cfg.journal,dir:result.directory},minimumHead:j.minimumHead()});assert.deepEqual(await next.recover(),two);const three=await add(next,frame(3,16),two.head);assert.equal(three.head.seq,3);await assert.rejects(j.recover(),/length/);assert.ok((await readdir(cfg.journal.dir)).includes('obj-'+'f'.repeat(64)));console.log(JSON.stringify({handoff:'exact',retained:result.reachableObjects,omitted:result.omittedObjects,finalSeq:three.head.seq}));
}));
test('external writer extension, race, mutation and pending adoption',()=>dirs(async cfg=>{
 const a=await start(cfg),b=await openChunkAnchor({...cfg,minimumHead:genesis()});const outcomes=await Promise.allSettled([add(a,frame(1),genesis()),add(b,frame(1,8),genesis())]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);const one=await a.recover();assert.deepEqual(a.minimumHead(),one.head);const raw=await createJournal(cfg.journal),two=await add(raw,frame(2,16),one.head);assert.equal((await a.recover({allowPending:true})).pending,true);assert.deepEqual(a.minimumHead(),one.head);const saved=await a.adopt(one.head,two.head);assert.deepEqual(saved.head,two.head);const f=frame(3,24),hash=await digest(f),p=a.append(f,hash,two.head);f.fill(0);await assert.rejects(a.recover(),/busy/);const three=await p;assert.deepEqual(await b.recover(),three);
}));
