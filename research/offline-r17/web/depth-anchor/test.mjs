import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,unlink,symlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openAnchoredJournal} from './anchor.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {createJournal} from '../depth-journal-incremental/journal.mjs';
async function withDirs(fn){const root=await mkdtemp(join(tmpdir(),'turing-r37-'));try{const cfg=config(root);await mkdir(cfg.journal.dir,{mode:0o700});await mkdir(cfg.anchor.dir,{mode:0o700});await fn(cfg,root);}finally{await rm(root,{recursive:true,force:true});}}
async function add(j,b,h){return j.append(b,await digest(b),h);}
async function crash(root,stage,h){const child=fork(new URL('./crash.mjs',import.meta.url),[root,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']});const exit=once(child,'exit');let timer;try{const reached=await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('child exited early');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('crash timeout')),10000);})]);assert.equal(reached,stage);}finally{clearTimeout(timer);child.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);}
test('explicit provisioning, durable head restart and stale CAS',()=>withDirs(async cfg=>{
 await assert.rejects(openAnchoredJournal(cfg),/not initialized/);const j=await openAnchoredJournal({...cfg,initialize:true});assert.deepEqual((await j.recover()).head,genesis());await assert.rejects(openAnchoredJournal({...cfg,initialize:true}),/already initialized/);
 const one=await add(j,frame(1),genesis()),reopened=await openAnchoredJournal(cfg);assert.deepEqual(await reopened.recover(),one);await assert.rejects(add(reopened,frame(2),genesis()),/stale anchor/);const two=await add(reopened,frame(2),one.head);assert.deepEqual(await j.recover({minimumHead:one.head}),two);assert.equal((await readdir(cfg.anchor.dir)).filter(n=>n.startsWith('anchor-')).length,3);
}));
test('three anchor publication SIGKILL boundaries, explicit adoption only before link',()=>withDirs(async (cfg,root)=>{
 const j=await openAnchoredJournal({...cfg,initialize:true}),one=await add(j,frame(1),genesis());await crash(root,'before-link',one.head);const r=await openAnchoredJournal(cfg);await assert.rejects(r.recover(),/length/);const pending=await r.recover({allowPending:true});assert.equal(pending.pending,true);assert.deepEqual(pending.anchoredHead,one.head);await assert.rejects(r.adopt(one.head,{...pending.head,tag:'1'.repeat(64)}),/mismatch/);const two=await r.adopt(one.head,pending.head);assert.equal(two.pending,false);await crash(root,'after-link',two.head);const three=await (await openAnchoredJournal(cfg)).recover();assert.equal(three.head.seq,3);assert.equal(three.pending,false);await crash(root,'after-sync',three.head);const four=await (await openAnchoredJournal(cfg)).recover();assert.equal(four.head.seq,4);assert.equal(four.pending,false);console.log(JSON.stringify({sigkill:3,finalSeq:4,explicitAdoptions:1}));
}));
test('intact independent anchor rejects journal rollback, external minimum rejects joint rollback',()=>withDirs(async cfg=>{
 const j=await openAnchoredJournal({...cfg,initialize:true}),one=await add(j,frame(1),genesis()),two=await add(j,frame(2),one.head);await unlink(join(cfg.journal.dir,'frame-02.json'));await assert.rejects(j.recover({allowPending:true}),/length/);await unlink(join(cfg.anchor.dir,'anchor-02.json'));await assert.rejects(j.recover({minimumHead:two.head}),/trusted minimum/);assert.deepEqual(await j.recover(),one);
}));
test('authentication, binding, missing marker, symlink and directory alias fail closed',()=>withDirs(async cfg=>{
 const j=await openAnchoredJournal({...cfg,initialize:true}),one=await add(j,frame(1),genesis()),p=join(cfg.anchor.dir,'anchor-01.json'),raw=await readFile(p,'utf8');const a=JSON.parse(raw);a.tag='0'.repeat(64);await writeFile(p,JSON.stringify(a));await assert.rejects(j.recover(),/authentication/);await writeFile(p,raw);
 await assert.rejects(openAnchoredJournal({...cfg,anchor:{...cfg.anchor,stream:'wrong'}}),/authentication/);await assert.rejects(openAnchoredJournal({...cfg,anchor:{...cfg.anchor,dir:cfg.journal.dir}}),/distinct/);await unlink(p);await symlink('anchor-00.json',p);await assert.rejects(j.recover(),/ELOOP/);await unlink(p);await writeFile(p,raw);await unlink(join(cfg.anchor.dir,'anchor-00.json'));await assert.rejects(j.recover(),/sequence/);assert.equal(one.head.seq,1);
}));
test('concurrent cooperating writers cannot publish conflicting successors',()=>withDirs(async cfg=>{
 const a=await openAnchoredJournal({...cfg,initialize:true}),b=await openAnchoredJournal(cfg);const results=await Promise.allSettled([add(a,frame(1,1),genesis()),add(b,frame(1,2),genesis())]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const winner=results.find(r=>r.status==='fulfilled').value;assert.deepEqual(await (await openAnchoredJournal(cfg)).recover(),winner);
}));
test('manual journal successor cannot silently advance anchor; no adoption of arbitrary head',()=>withDirs(async cfg=>{
 const a=await openAnchoredJournal({...cfg,initialize:true}),j=await createJournal(cfg.journal),out=await add(j,frame(1),genesis());await assert.rejects(a.recover(),/length/);await assert.rejects(a.adopt(genesis(),{seq:1,tag:'2'.repeat(64)}),/mismatch/);const adopted=await a.adopt(genesis(),out.head);assert.deepEqual(adopted.anchoredHead,out.head);assert.deepEqual(await a.recover(),adopted);
}));
