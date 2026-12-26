import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createJournal} from '../depth-large/journal.mjs';
import {openCheckpointStore} from './store.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleURL=new URL('../depth-chunks/project.wasm',import.meta.url),moduleBytes=new Uint8Array(await readFile(moduleURL)),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(51),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const config=dir=>({dir,key,stream:'r49b-test',moduleBytes,moduleHash});
const frame=(seq,z)=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1)});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
const filename=h=>'checkpoint-'+String(h.seq).padStart(2,'0')+'-'+h.tag+'.bin';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r49b-')),jdir=join(root,'journal'),cdir=join(root,'checkpoints');try{await mkdir(jdir,{mode:0o700});await mkdir(cdir,{mode:0o700});await fn(jdir,cdir);}finally{await rm(root,{recursive:true,force:true});}}
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
function childRead(jdir,cdir,h){const source=`import {readFile} from 'node:fs/promises';import {createJournal} from ${JSON.stringify(new URL('../depth-large/journal.mjs',import.meta.url).href)};import {openCheckpointStore} from ${JSON.stringify(new URL('./store.mjs',import.meta.url).href)};import {digest} from ${JSON.stringify(new URL('../depth-ingest/format.mjs',import.meta.url).href)};const [dir,store,head]=process.argv.slice(1),moduleBytes=new Uint8Array(await readFile(new URL(${JSON.stringify(moduleURL.href)}))),moduleHash=await digest(moduleBytes),key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(51),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);const journal=await createJournal({dir,key,stream:'r49b-test',moduleBytes,moduleHash}),s=await openCheckpointStore({dir:store,journal}),r=await s.load(JSON.parse(head));console.log(JSON.stringify({head:r.head,state:r.state,bytes:r.bytes.length,sha:await digest(r.bytes)}));`;return JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',source,jdir,cdir,JSON.stringify(h)],{encoding:'utf8',timeout:10000}));}
test('all seventeen checkpoints publish, restart and retain original frame bytes',()=>dirs(async(jdir,cdir)=>{
 const j=await createJournal(config(jdir)),s=await openCheckpointStore({dir:cdir,journal:j});let h=genesis(),total=0,last;const expected=[];
 for(let i=0;i<=16;i++){if(i)last=await add(j,frame(i,i-1),h);if(i)h=last.head;const c=await j.exportCheckpoint(h),before=await hashes(jdir),r=await s.publish(c.bytes,h);assert.equal(r.reused,false);assert.equal(r.bytes,c.bytes.length);assert.deepEqual(r.state,c.state);assert.deepEqual(await s.load(h),c);assert.deepEqual(await hashes(jdir),before);total+=r.bytes;expected.push([filename(h),await digest(c.bytes)]);}
 assert.equal(last.state.chunks,128);assert.equal(last.state.occupied,65536);assert.deepEqual(await hashes(cdir),expected.sort((a,b)=>a[0]<b[0]?-1:1));const c=await j.exportCheckpoint(h),fresh=childRead(jdir,cdir,h);assert.deepEqual(fresh,{head:h,state:last.state,bytes:262740,sha:await digest(c.bytes)});assert.deepEqual(await (await createJournal(config(jdir))).recover(h),last);console.log(JSON.stringify({prefixes:17,checkpoints:17,storedBytes:total,fullCheckpointBytes:fresh.bytes,chunks:last.state.chunks,voxels:last.state.occupied,freshProcess:true}));
}));
test('missing checkpoint regenerates only from explicitly retained journal head',()=>dirs(async(jdir,cdir)=>{
 const j=await createJournal(config(jdir)),s=await openCheckpointStore({dir:cdir,journal:j}),one=await add(j,frame(1,0),genesis()),old=await j.exportCheckpoint(one.head);await s.publish(old.bytes,one.head);const before=await hashes(cdir),two=await add(j,frame(2,1),one.head);await assert.rejects(s.load(two.head),{code:'ENOENT'});await assert.rejects(s.load(one.head),/journal length/);assert.deepEqual(await hashes(cdir),before);const next=await j.exportCheckpoint(two.head);assert.equal((await s.publish(next.bytes,two.head)).reused,false);assert.equal((await s.publish(next.bytes,two.head)).reused,true);assert.deepEqual(await s.load(two.head),next);assert.equal((await hashes(cdir)).length,2);assert.equal(await digest(await readFile(join(cdir,filename(one.head)))),before[0][1]);
}));
test('interrupted checkpoint publication preserves committed journal and permits verified retry',()=>dirs(async(jdir,cdir)=>{
 const j=await createJournal(config(jdir)),one=await add(j,frame(1,0),genesis()),c=await j.exportCheckpoint(one.head),before=await hashes(jdir);let stage='before-link';const s=await openCheckpointStore({dir:cdir,journal:j,phase:async p=>{if(p===stage)throw Error('injected');}});await assert.rejects(s.publish(c.bytes,one.head),/injected/);assert.deepEqual(await readdir(cdir),[]);stage='after-link';await assert.rejects(s.publish(c.bytes,one.head),/injected/);stage='';assert.equal((await s.publish(c.bytes,one.head)).reused,true);assert.deepEqual(await s.load(one.head),c);assert.deepEqual(await hashes(jdir),before);assert.deepEqual(await j.recover(one.head),one);
}));
test('invalid checkpoint and mismatched head are refused before publication',()=>dirs(async(jdir,cdir)=>{
 const j=await createJournal(config(jdir)),one=await add(j,frame(1,0),genesis()),c=await j.exportCheckpoint(one.head),s=await openCheckpointStore({dir:cdir,journal:j}),bad=c.bytes.slice();new DataView(bad.buffer).setUint32(8,2,true);await assert.rejects(s.publish(bad,one.head),/checkpoint header/);await assert.rejects(s.publish(c.bytes,{...one.head,tag:'f'.repeat(64)}),/head mismatch/);assert.deepEqual(await readdir(cdir),[]);await s.publish(c.bytes,one.head);const path=join(cdir,filename(one.head));await writeFile(path,bad);await assert.rejects(s.load(one.head),/checkpoint header/);await assert.rejects(s.publish(c.bytes,one.head),/checkpoint conflict/);assert.deepEqual(new Uint8Array(await readFile(path)),bad);assert.deepEqual(await j.recover(one.head),one);
}));
