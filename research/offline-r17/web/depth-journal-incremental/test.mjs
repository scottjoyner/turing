import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,writeFile,unlink,readdir,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createJournal} from './journal.mjs';
import {args,frame,moduleHash,moduleBytes,key} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis,seal} from '../poc009/chain.mjs';
import {createSeries} from '../depth-incremental/series.mjs';
async function withDir(f){const dir=await mkdtemp(join(tmpdir(),'turing-r35-'));try{await f(dir);}finally{await rm(dir,{recursive:true,force:true});}}
async function append(j,b,h){return j.append(b,await digest(b),h);}
async function crash(dir,stage,h){const child=fork(new URL('./crash.mjs',import.meta.url),[dir,stage,String(h.seq),h.tag],{stdio:['ignore','ignore','inherit','ipc']});const exit=once(child,'exit');let timer;try{const reached=await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('child exited early');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('crash timeout')),10000);})]);assert.equal(reached,stage);}finally{clearTimeout(timer);child.kill('SIGKILL');}const [code,signal]=await exit;assert.equal(code,null);assert.equal(signal,'SIGKILL');}
test('full widened-counter series is durable and exactly replayable',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),s=await createSeries(moduleBytes,moduleHash);let h=genesis(),world=s.snapshot();
 for(let i=1;i<=16;i++){const b=frame(i,0,true),r=await append(j,b,h);world=await s.append(b,await digest(b),world.head);assert.deepEqual(r.snapshot,world);h=r.head;}
 const reopened=await createJournal(args(dir));assert.deepEqual(await reopened.recover(h),{head:h,pending:false,snapshot:world});assert.deepEqual(world.result.voxels,[[16,16,17,65536]]);await assert.rejects(append(j,frame(16),h),/capacity/);
 const files=(await readdir(dir)).filter(n=>n.startsWith('frame-'));assert.equal(files.length,16);console.log(JSON.stringify({frames:16,observations:65536,records:files.length,head:h}));
}));
test('SIGKILL before link and both post-link phases preserve explicit head adoption',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),one=await append(j,frame(1),genesis());await crash(dir,'before-link',one.head);assert.deepEqual(await j.recover(one.head),one);
 await crash(dir,'after-link',one.head);await assert.rejects(j.recover(one.head),/length/);const two=await j.recover(one.head,{allowPending:true});assert.equal(two.pending,true);await assert.rejects(append(j,frame(2),one.head),/length/);
 await crash(dir,'after-sync',two.head);const three=await j.recover(two.head,{allowPending:true});assert.equal(three.pending,true);assert.equal(three.head.seq,3);assert.deepEqual((await j.recover(three.head)).snapshot,three.snapshot);
 console.log(JSON.stringify({sigkill:3,finalSeq:3}));
}));
test('cooperating writers publish exactly one candidate for a sequence',()=>withDir(async dir=>{
 const a=await createJournal(args(dir)),b=await createJournal(args(dir));const all=await Promise.allSettled([append(a,frame(1,1),genesis()),append(b,frame(1,2),genesis())]);assert.equal(all.filter(x=>x.status==='fulfilled').length,1);assert.match(all.find(x=>x.status==='rejected').reason.message,/conflict|length/);const winner=all.find(x=>x.status==='fulfilled').value;assert.deepEqual(await a.recover(winner.head),winner);
}));
test('authenticated legacy-domain record is not accepted or modified',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),b=frame(1),p=new TextEncoder().encode(JSON.stringify(['turing/depth-journal/v1',moduleHash,await digest(b),1,'1'.repeat(64)]));const record=await seal(key,args(dir).stream,genesis(),p),raw=JSON.stringify({record,frame:Buffer.from(b).toString('base64')}),path=join(dir,'frame-01.json');await writeFile(path,raw,{mode:0o600});const h={seq:record.seq,tag:record.tag};await assert.rejects(j.recover(h),/ABI\/domain/);await assert.rejects(append(j,frame(2),h),/ABI\/domain/);assert.equal(await readFile(path,'utf8'),raw);
}));
test('tampered frame, wrong head, wrong stream, truncation and symlink fail closed',()=>withDir(async dir=>{
 const j=await createJournal(args(dir)),one=await append(j,frame(1),genesis()),two=await append(j,frame(2),one.head),path=join(dir,'frame-02.json'),raw=await readFile(path,'utf8');const altered=JSON.parse(raw);const b=Buffer.from(altered.frame,'base64');b.writeFloatLE(3,96);altered.frame=b.toString('base64');await writeFile(path,JSON.stringify(altered));await assert.rejects(j.recover(two.head),/replay binding/);await writeFile(path,raw);await assert.rejects(j.recover({...two.head,tag:'0'.repeat(64)}),/trusted head/);await assert.rejects((await createJournal({...args(dir),stream:'other'})).recover(two.head),/authentication/);await unlink(path);await assert.rejects(j.recover(two.head),/length/);await symlink('frame-01.json',path);await assert.rejects(j.recover(two.head),/ELOOP/);await unlink(path);await writeFile(path,raw);assert.deepEqual(await j.recover(two.head),two);
}));
test('invalid binary, stale head, digest and caller mutation do not alter admitted state',()=>withDir(async dir=>{
 const j=await createJournal(args(dir));const b=frame(1),hash=await digest(b),promise=j.append(b,hash,genesis());b.fill(0);const one=await promise;await assert.rejects(j.append(frame(2),'0'.repeat(64),one.head),/digest/);await assert.rejects(append(j,frame(2),genesis()),/sequence/);await assert.rejects(append(j,frame(3),one.head),/sequence/);assert.deepEqual(await j.recover(one.head),one);
 const tiny=new Uint8Array([0,97,115,109,1,0,0,0]);await assert.rejects(createJournal({...args(dir),moduleBytes:tiny,moduleHash:await digest(tiny)}),/ABI/);
}));
