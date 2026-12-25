import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,writeFile,unlink,readdir,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createJournal} from './journal.mjs';
import {args,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {createSeries} from '../depth-incremental/series.mjs';
async function withDir(f){const dir=await mkdtemp(join(tmpdir(),'turing-depth-'));try{await f(dir);}finally{await rm(dir,{recursive:true,force:true});}}
async function append(j,b,h){return j.append(b,await digest(b),h);}
async function crash(dir,stage,h){const child=fork(new URL('./crash.mjs',import.meta.url),[dir,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']});const exit=once(child,'exit');let timer;try{const reached=await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('child exited early');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('crash timeout')),10000);})]);assert.equal(reached,stage);}finally{clearTimeout(timer);child.kill('SIGKILL');}const [code,signal]=await exit;assert.equal(code,null);assert.equal(signal,'SIGKILL');}
test('reopen authenticates and replays exact geometry with no stored mutable world snapshot',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),s=await createSeries(args(dir).moduleBytes,args(dir).moduleHash);let h=genesis(),world=s.snapshot();
 for(let i=1;i<=4;i++){const b=frame(i,i),r=await append(j,b,h);world=await s.append(b,await digest(b),world.head);assert.deepEqual(r.snapshot,world);h=r.head;}
 const reopened=await createJournal(args(dir));assert.deepEqual(await reopened.recover(h),{head:h,pending:false,snapshot:world});await assert.rejects(reopened.recover(genesis(),{allowPending:true}),/length/);
 assert.equal((await readdir(dir)).filter(n=>n.startsWith('frame-')).length,4);console.log(JSON.stringify({replayed:4,observations:world.result.accepted.reduce((a,b)=>a+b,0),head:h}));
}));
test('real SIGKILL before publication leaves prior head; after publication requires explicit adoption',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),one=await append(j,frame(1),genesis());await crash(dir,'before-link',one.head);assert.deepEqual(await j.recover(one.head),one);
 await crash(dir,'after-link',one.head);await assert.rejects(j.recover(one.head),/length/);const two=await j.recover(one.head,{allowPending:true});assert.equal(two.pending,true);assert.equal(two.head.seq,2);await assert.rejects(append(j,frame(2),one.head),/length/);
 const exact=await j.recover(two.head);assert.equal(exact.pending,false);assert.deepEqual(exact.snapshot,two.snapshot);
 await crash(dir,'after-sync',two.head);const three=await j.recover(two.head,{allowPending:true});assert.equal(three.pending,true);assert.equal(three.head.seq,3);assert.equal((await j.recover(three.head)).pending,false);assert.equal(three.snapshot.result.accepted.length,3);
 console.log(JSON.stringify({sigkill:3,prePublication:'prior head',linkedTail:'explicit adoption',syncedTail:'explicit adoption',finalSeq:three.head.seq}));
}));
test('racing writers cannot overwrite a record and stale writers cannot advance',()=>withDir(async dir=>{
 const a=await createJournal(args(dir)),b=await createJournal(args(dir));const all=await Promise.allSettled([append(a,frame(1,1),genesis()),append(b,frame(1,2),genesis())]);assert.equal(all.filter(x=>x.status==='fulfilled').length,1);assert.match(all.find(x=>x.status==='rejected').reason.message,/conflict|length/);const winner=all.find(x=>x.status==='fulfilled').value;assert.deepEqual(await a.recover(winner.head),winner);await assert.rejects(append(b,frame(1,3),genesis()),/length/);
}));
test('tamper, truncation, wrong key/stream and symlink refuse recovery',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),one=await append(j,frame(1),genesis()),two=await append(j,frame(2),one.head),p=join(dir,'frame-02.json'),original=await readFile(p,'utf8');
 const bad=JSON.parse(original);bad.record.tag='0'.repeat(64);await writeFile(p,JSON.stringify(bad));await assert.rejects(j.recover(two.head),/authentication|head/);
 const altered=JSON.parse(original);const bytes=Buffer.from(altered.frame,'base64');bytes.writeFloatLE(3,96);altered.frame=bytes.toString('base64');await writeFile(p,JSON.stringify(altered));await assert.rejects(j.recover(two.head),/replay binding/);
 await writeFile(p,original);await assert.rejects(j.recover({...two.head,tag:'0'.repeat(64)}),/trusted head/);
 const other=await createJournal({...args(dir),stream:'other'});await assert.rejects(other.recover(two.head),/authentication/);const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);await assert.rejects((await createJournal({...args(dir),key})).recover(two.head),/authentication/);
 await unlink(p);await assert.rejects(j.recover(two.head),/length/);await symlink('frame-01.json',p);await assert.rejects(j.recover(two.head),/ELOOP/);await unlink(p);await writeFile(p,'x'.repeat(24577));await assert.rejects(j.recover(two.head),/size/);await writeFile(p,original);assert.deepEqual(await j.recover(two.head),two);
}));
test('input validation and capacity preserve durable head',()=>withDir(async dir=>{
 const j=await createJournal(args(dir));let h=genesis();const b=frame(1),hash=await digest(b),pending=j.append(b,hash,h);b.fill(0);h=(await pending).head;await assert.rejects(j.append(frame(2),'0'.repeat(64),h),/digest/);await assert.rejects(append(j,frame(3),h),/sequence/);
 for(let i=2;i<=16;i++)h=(await append(j,frame(i),h)).head;assert.equal(h.seq,16);await assert.rejects(append(j,frame(16),h),/sequence|capacity/);assert.equal((await j.recover(h)).snapshot.result.accepted.length,16);
}));
test('warm durable path projects each frame once, cold recovery once, including uint16 saturation boundary',()=>withDir(async dir=>{
 const {encode}=await import('../depth-ingest/format.mjs');const j=await createJournal(args(dir));let h=genesis(),last;
 for(let i=1;i<=16;i++){const b=encode({seq:i,width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth:new Array(4096).fill(1)});last=await append(j,b,h);h=last.head;}
 assert.deepEqual(last.snapshot.result.voxels,[[16,16,17,65536]]);assert.equal(j.metrics().projectedSamples,65536);assert.equal(j.metrics().reusedRecords,120);
 assert.deepEqual(await j.recover(h),last);assert.equal(j.metrics().projectedSamples,65536);
 const cold=await createJournal(args(dir));assert.deepEqual(await cold.recover(h),last);assert.equal(cold.metrics().projectedSamples,65536);assert.deepEqual(await cold.recover(h),last);assert.equal(cold.metrics().projectedSamples,65536);
 console.log(JSON.stringify({suite:'durable-saturation',observations:65536,warmProjected:j.metrics().projectedSamples,coldProjected:cold.metrics().projectedSamples,uncachedIncrementalAppendSamples:557056,reusedRecords:j.metrics().reusedRecords}));
}));
test('warm cache reauthenticates disk; frame tamper and failed publication cannot poison it',()=>withDir(async dir=>{
 let fail='';const j=await createJournal({...args(dir),phase:async p=>{if(p===fail)throw Error('injected failure');}}),one=await append(j,frame(1),genesis()),p=join(dir,'frame-01.json'),raw=await readFile(p,'utf8');
 const bad=JSON.parse(raw),b=Buffer.from(bad.frame,'base64');b.writeFloatLE(3,96);bad.frame=b.toString('base64');await writeFile(p,JSON.stringify(bad));await assert.rejects(j.recover(one.head),/replay binding/);
 await writeFile(p,raw);assert.deepEqual(await j.recover(one.head),one);
 fail='before-link';await assert.rejects(append(j,frame(2,2),one.head),/injected failure/);assert.deepEqual(await j.recover(one.head),one);
 fail='after-link';await assert.rejects(append(j,frame(2,3),one.head),/injected failure/);const pending=await j.recover(one.head,{allowPending:true});assert.equal(pending.pending,true);assert.equal(pending.head.seq,2);fail='';const two=await j.recover(pending.head);assert.equal(two.pending,false);
 const cold=await createJournal(args(dir));assert.deepEqual(await cold.recover(two.head),two);
}));
test('separate writer extension reuses verified prefix, same-instance overlap refused',()=>withDir(async dir=>{
 const a=await createJournal(args(dir)),b=await createJournal(args(dir)),one=await append(a,frame(1),genesis());const two=await append(b,frame(2),one.head);
 const pending=a.recover(one.head,{allowPending:true});await assert.rejects(a.recover(one.head,{allowPending:true}),/busy/);const adopted=await pending;assert.equal(adopted.pending,true);assert.deepEqual(adopted.snapshot,two.snapshot);assert.equal(a.metrics().projectedSamples,8);
 assert.deepEqual(await a.recover(two.head),two);assert.equal(a.metrics().projectedSamples,8);
}));
test('legacy journal and decoder are not silently interpreted as incremental',()=>withDir(async dir=>{
 const {createJournal:legacy}=await import('../depth-journal/journal.mjs'),{args:legacyArgs}=await import('../depth-journal/fixture.mjs');const old=await legacy(legacyArgs(dir)),one=await append(old,frame(1),genesis());
 await assert.rejects(createJournal(legacyArgs(dir)),/ABI/);const newer=await createJournal({...args(dir),key:legacyArgs(dir).key,stream:legacyArgs(dir).stream});await assert.rejects(newer.recover(one.head),/ABI\/domain/);assert.deepEqual(await old.recover(one.head),one);
}));
