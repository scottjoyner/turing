import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,unlink,readdir,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openAuthority} from './authority.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r41-'));try{const cfg=config(root);await mkdir(cfg.journal.dir,{mode:0o700});await mkdir(cfg.authority.dir,{mode:0o700});await fn(cfg,root);}finally{await rm(root,{recursive:true,force:true});}}
const open=(cfg,minimumHead=genesis(),over={})=>openAuthority({...cfg,minimumHead,...over});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function crash(root,stage,h){const child=fork(new URL('./crash.mjs',import.meta.url),[root,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']}),exit=once(child,'exit');let timer;try{assert.equal(await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),10000);})]),stage);}finally{clearTimeout(timer);child.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);}
test('real R39 journal: provisioning, exact restart, cross-seam geometry and stale CAS',()=>dirs(async cfg=>{
 await assert.rejects(openAuthority(cfg),/trusted head/);await assert.rejects(open(cfg),/not initialized/);const a=await open(cfg,genesis(),{initialize:true});await assert.rejects(open(cfg,genesis(),{initialize:true}),/already initialized/);
 const one=await add(a,frame(1),genesis()),two=await add(a,frame(2,8),one.head);assert.equal(two.snapshot.result.chunks.length,3);assert.equal(two.snapshot.result.edges.length,2);assert.equal(two.snapshot.result.faces.length,36);assert.equal(two.indexHash.length,64);const b=await open(cfg,one.head);assert.deepEqual(await b.recover(),two);assert.deepEqual(b.minimumHead(),two.head);await assert.rejects(add(b,frame(3),one.head),/stale authority/);console.log(JSON.stringify({frames:2,chunks:3,edges:2,faces:36}));
}));
test('three real SIGKILL authority boundaries recover exact acknowledged or pending R39 state',()=>dirs(async(cfg,root)=>{
 const a=await open(cfg,genesis(),{initialize:true}),one=await add(a,frame(1),genesis());await crash(root,'before-link',one.head);const b=await open(cfg,one.head);await assert.rejects(b.recover(),/length/);const pending=await b.recover({allowPending:true});assert.equal(pending.pending,true);assert.deepEqual(pending.anchoredHead,one.head);await assert.rejects(b.adopt(one.head,{seq:2,tag:'0'.repeat(64)}),/mismatch/);const two=await b.adopt(one.head,pending.head);assert.equal(two.pending,false);await crash(root,'after-link',two.head);const three=await (await open(cfg,two.head)).recover();await crash(root,'after-sync',three.head);const four=await (await open(cfg,three.head)).recover();assert.equal(four.head.seq,4);assert.equal(four.pending,false);assert.equal(four.snapshot.result.accepted.reduce((s,n)=>s+n,0),16);console.log(JSON.stringify({sigkill:3,explicitAdoptions:1,finalSeq:4,observations:16}));
}));
test('intact authority rejects data rollback; live and external minima reject joint rollback',()=>dirs(async cfg=>{
 const a=await open(cfg,genesis(),{initialize:true}),one=await add(a,frame(1),genesis()),two=await add(a,frame(2,8),one.head);await unlink(join(cfg.journal.dir,'frame-02.json'));await assert.rejects(a.recover({allowPending:true}),/length/);await unlink(join(cfg.authority.dir,'authority-02.json'));await assert.rejects(a.recover(),/trusted minimum/);await assert.rejects(open(cfg,two.head),/trusted minimum/);assert.deepEqual(await (await open(cfg,one.head)).recover(),one);
}));
test('configuration binding, wrong stream, receipt tampering, symlink, bounded scan and nested directory refusal',()=>dirs(async cfg=>{
 const a=await open(cfg,genesis(),{initialize:true}),one=await add(a,frame(1),genesis()),p=join(cfg.authority.dir,'authority-01.json'),raw=await readFile(p,'utf8');await assert.rejects(open({...cfg,journal:{...cfg.journal,maxChunks:63}},one.head),/binding/);await assert.rejects(open({...cfg,authority:{...cfg.authority,stream:'other'}},one.head),/authentication/);
 const altered=JSON.parse(raw);altered.tag='0'.repeat(64);await writeFile(p,JSON.stringify(altered));await assert.rejects(a.recover(),/authentication/);await unlink(p);await symlink('authority-00.json',p);await assert.rejects(a.recover(),/ELOOP/);await unlink(p);await writeFile(p,raw);
 const nested=join(cfg.journal.dir,'nested');await mkdir(nested,{mode:0o700});await assert.rejects(open({...cfg,authority:{...cfg.authority,dir:nested}},one.head),/separate directories/);for(let i=0;i<256;i++)await writeFile(join(cfg.authority.dir,'extra-'+i),'x');await assert.rejects(a.recover(),/inventory budget/);
}));
test('competing cooperating writers publish one successor and raw journal append requires adoption',()=>dirs(async cfg=>{
 const a=await open(cfg,genesis(),{initialize:true}),b=await open(cfg),results=await Promise.allSettled([add(a,frame(1),genesis()),add(b,frame(1,1),genesis())]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const one=results.find(r=>r.status==='fulfilled').value;assert.deepEqual(await a.recover(),one);
 const direct=await createJournal(cfg.journal),two=await add(direct,frame(2,8),one.head);await assert.rejects(a.recover(),/length/);const adopted=await a.adopt(one.head,two.head);assert.equal(adopted.indexHash,two.indexHash);assert.deepEqual(adopted.snapshot,two.snapshot);
}));
test('rejected stale operation remembers authenticated newer floor; caller mutation is isolated',()=>dirs(async cfg=>{
 const a=await open(cfg,genesis(),{initialize:true}),b=await open(cfg),bytes=frame(1),hash=await digest(bytes),pending=b.append(bytes,hash,genesis());bytes.fill(0);await assert.rejects(b.recover(),/busy/);const one=await pending;await assert.rejects(add(a,frame(2),genesis()),/stale authority/);assert.deepEqual(a.minimumHead(),one.head);await unlink(join(cfg.journal.dir,'frame-01.json'));await unlink(join(cfg.authority.dir,'authority-01.json'));await assert.rejects(a.recover(),/trusted minimum/);
}));
test('quiescent compaction handoff preserves authority, source bytes and historical reachability',()=>dirs(async(cfg,root)=>{
 const {compact}=await import('../depth-chunk-compaction/compact.mjs'),{auditObjects}=await import('../depth-chunk-lifecycle/audit.mjs');
 const a=await open(cfg,genesis(),{initialize:true}),one=await add(a,frame(1),genesis()),two=await add(a,frame(2,8),one.head);
 const orphan=new TextEncoder().encode('unpublished'),orphanName='obj-'+await digest(orphan);await writeFile(join(cfg.journal.dir,orphanName),orphan);
 const names=await readdir(cfg.journal.dir),before=await Promise.all(names.map(n=>readFile(join(cfg.journal.dir,n))));
 const audit=await auditObjects({...cfg.journal,expectedHead:two.head});assert.deepEqual(audit.orphanCandidates,[orphanName]);
 const copy=await compact({source:cfg.journal,destinationParent:root,trustedHead:two.head});assert.equal(copy.omittedObjects,1);assert.equal(copy.reachableObjects,audit.liveObjects);
 const switched=await open({...cfg,journal:{...cfg.journal,dir:copy.directory}},two.head);assert.deepEqual(await switched.recover(),two);
 const three=await add(switched,frame(3,16),two.head);assert.equal(three.head.seq,3);assert.deepEqual(await Promise.all(names.map(n=>readFile(join(cfg.journal.dir,n)))),before);assert.deepEqual(await readdir(cfg.journal.dir),names);
 await assert.rejects(a.recover(),/length/);console.log(JSON.stringify({handoff:true,liveObjects:audit.liveObjects,omittedObjects:copy.omittedObjects,sourceUnchanged:true,finalSeq:three.head.seq}));
}));
