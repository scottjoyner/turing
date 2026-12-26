import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,rename,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openLifecycleGate} from './gate.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {openCheckpointStore} from '../depth-large-checkpoint-store/store.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(52),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r50a-'));try{const c={dir:join(root,'control'),journalDir:join(root,'journal'),checkpointDir:join(root,'checkpoints')};for(const p of Object.values(c))await mkdir(p,{mode:0o700});await fn(c,root);}finally{await rm(root,{recursive:true,force:true});}}
const init=c=>openLifecycleGate({...c,initialize:true});
const frame=seq=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,seq-1],depth:[1,1,1,1]});
async function contents(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
test('single lifecycle lock spans real journal append and checkpoint publication',()=>dirs(async c=>{
 const a=await init(c),b=await openLifecycleGate(c),j=await createJournal({dir:c.journalDir,key,stream:'r50a-journal',moduleBytes,moduleHash}),s=await openCheckpointStore({dir:c.checkpointDir,journal:j});let release,entered;const pause=new Promise(r=>release=r),at=new Promise(r=>entered=r);
 const pending=a.run(async()=>{const f=frame(1),out=await j.append(f,await digest(f),genesis());entered();await pause;const cp=await j.exportCheckpoint(out.head);await s.publish(cp.bytes,out.head);return out;});await at;
 try{await assert.rejects(b.run(()=>{throw Error('unexpected callback');}),/lifecycle busy/);await assert.rejects(a.run(()=>{}),/lifecycle busy/);assert.equal((await readdir(c.checkpointDir)).length,0);}finally{release();}
 const one=await pending;assert.deepEqual((await b.run(()=>s.load(one.head))).state,one.state);const before=await contents(c.journalDir);await assert.rejects(b.run(async()=>{throw Error('injected');}),/injected/);assert.deepEqual(await a.run(()=>j.recover(one.head)),one);assert.deepEqual(await contents(c.journalDir),before);console.log(JSON.stringify({committedFrames:1,checkpointFiles:1,excludedWhilePending:true}));
}));
test('binding rejects mismatched pair, duplicate initialization and replaced directories',()=>dirs(async(c,root)=>{
 await assert.rejects(openLifecycleGate(c),{code:'ENOENT'});const a=await init(c);await assert.rejects(init(c),{code:'EEXIST'});const other=join(root,'other');await mkdir(other,{mode:0o700});await assert.rejects(openLifecycleGate({...c,checkpointDir:other}),/binding mismatch/);await assert.rejects(openLifecycleGate({...c,checkpointDir:c.journalDir}),/distinct directories/);await rename(c.checkpointDir,c.checkpointDir+'-old');await mkdir(c.checkpointDir,{mode:0o700});await assert.rejects(a.run(()=>{}),/directory identity changed/);await assert.rejects(openLifecycleGate(c),/binding mismatch/);
}));
test('replacement lock inode and changed control binding fail closed',()=>dirs(async c=>{
 const a=await init(c),p=join(c.dir,'binding.json'),raw=await readFile(p,'utf8');await writeFile(p,raw+' ');await assert.rejects(a.run(()=>{}),/binding mismatch/);await writeFile(p,raw);assert.equal(await a.run(()=>42),42);await rename(join(c.dir,'.lock'),join(c.dir,'.old-lock'));await writeFile(join(c.dir,'.lock'),'',{mode:0o600});await assert.rejects(a.run(()=>{}),/binding mismatch/);await assert.rejects(openLifecycleGate(c),/binding mismatch/);
}));
test('actual process termination releases the shared advisory lock',()=>dirs(async c=>{
 const a=await init(c),child=fork(new URL('./holder.mjs',import.meta.url),Object.values(c),{stdio:['ignore','ignore','inherit','ipc']}),exit=once(child,'exit');let timer;
 try{assert.equal(await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('early exit');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),5000);})]),'locked');await assert.rejects(a.run(()=>{}),/lifecycle busy/);}finally{clearTimeout(timer);child.kill('SIGKILL');}assert.deepEqual(await exit,[null,'SIGKILL']);assert.equal(await a.run(()=>42),42);console.log(JSON.stringify({sigkill:1,lockReleased:true}));
}));
