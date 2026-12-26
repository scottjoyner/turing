import assert from 'node:assert/strict';
import {test,mock} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {genesis,seal} from '../poc009/chain.mjs';
// Isolate real R46 lock/receipt logic from the WASM journal. No projection claim.
let writes=0;
async function backend({minimumHead}){
 const h={...minimumHead};return {minimumHead:()=>({...h}),recover:async()=>({head:{...h},pending:false}),append:async()=>{writes++;throw Error('unexpected backend write');},adopt:async()=>{writes++;throw Error('unexpected backend adoption');}};
}
mock.module('../depth-chunk-anchor/anchor.mjs',{namedExports:{openChunkAnchor:backend,openCheckpointChunkAnchor:backend}});
mock.module('../depth-chunk-compaction/compact.mjs',{namedExports:{compact:async()=>{throw Error('unexpected backend compaction');}}});
const {openFencedChunkAnchor}=await import('./fence.mjs');
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const keys=await Promise.all([key(1),key(2),key(3)]);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r47-'));try{for(const n of ['journal','anchor','control','destination','other'])await mkdir(join(root,n),{mode:0o700});const c={journal:{dir:join(root,'journal'),key:keys[0],stream:'journal',moduleBytes:new Uint8Array(8),moduleHash:'a'.repeat(64)},anchor:{dir:join(root,'anchor'),key:keys[1],stream:'anchor'},control:{dir:join(root,'control'),key:keys[2],stream:'control'},minimumHead:genesis()};await fn(c,root);}finally{await rm(root,{recursive:true,force:true});}}
const start=c=>openFencedChunkAnchor({...c,minimumGeneration:genesis(),initialize:true});
const open=(c,t,over={})=>openFencedChunkAnchor({...c,minimumGeneration:t,...over});
const file=(c,n)=>join(c.control.dir,'generation-'+String(n).padStart(2,'0')+'.json');
const read=async p=>JSON.parse(await readFile(p,'utf8'));
test('stale refusal remembers authenticated newer generation; restored old chain cannot admit a write',()=>dirs(async(c,root)=>{
 const a=await start(c),old=a.generation(),b=await open(c,old),d=join(root,'destination'),out=await a.handoff(d,genesis());
 await assert.rejects(b.recover(),/stale generation/);assert.deepEqual(b.generation(),old);
 const raw=await readFile(file(c,2));await unlink(file(c,2));const prior=writes;
 await assert.rejects(b.append(new Uint8Array(100),'a'.repeat(64),genesis()),/generation below trusted minimum/);assert.equal(writes,prior);assert.deepEqual(b.minimumGeneration(),out.generation);
 await assert.rejects(open(c,out.generation),/generation below trusted minimum/);
 await writeFile(file(c,2),raw);const next=await open({...c,journal:{...c.journal,dir:d}},out.generation);assert.deepEqual(next.minimumGeneration(),out.generation);assert.equal((await next.recover()).head.seq,0);
}));
test('successful handoff immediately advances observed floor but never retokens old handle',()=>dirs(async(c,root)=>{
 const a=await start(c),old=a.generation(),out=await a.handoff(join(root,'destination'),genesis());assert.deepEqual(a.generation(),old);assert.deepEqual(a.minimumGeneration(),out.generation);const detached=a.minimumGeneration();detached.tag='0'.repeat(64);assert.deepEqual(a.minimumGeneration(),out.generation);
 await unlink(file(c,2));await assert.rejects(a.recover(),/generation below trusted minimum/);
}));
test('same-height authenticated fork fails membership check; valid original successor restores recovery',()=>dirs(async(c,root)=>{
 const a=await start(c),old=a.generation(),out=await a.handoff(join(root,'destination'),genesis()),dest={...c,journal:{...c.journal,dir:join(root,'destination')}},b=await open(dest,out.generation),p=file(c,2),r=await read(p),raw=JSON.stringify(r);
 const payload=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));payload[2]={seq:1,tag:'b'.repeat(64)};const fork=await seal(c.control.key,c.control.stream,old,new TextEncoder().encode(JSON.stringify(payload)));await writeFile(p,JSON.stringify(fork));await assert.rejects(b.recover(),/generation below trusted minimum/);assert.deepEqual(b.minimumGeneration(),out.generation);await writeFile(p,raw);assert.equal((await b.recover()).head.seq,0);
}));
test('failed authentication does not advance floor; explicit successor adoption still works',()=>dirs(async(c,root)=>{
 const a=await start(c),old=a.generation(),b=await open(c,old),out=await a.handoff(join(root,'destination'),genesis()),p=file(c,2),r=await read(p),raw=JSON.stringify(r);r.tag='f'.repeat(64);await writeFile(p,JSON.stringify(r));await assert.rejects(b.recover(),/authentication/);assert.deepEqual(b.minimumGeneration(),old);await writeFile(p,raw);
 const dest={...c,journal:{...c.journal,dir:join(root,'destination')}};await assert.rejects(open(dest,old),/stale generation/);const next=await open(dest,old,{adoptGeneration:true});assert.deepEqual(next.generation(),out.generation);assert.deepEqual(next.minimumGeneration(),out.generation);
}));
test('linked successor after injected interruption becomes observed only after verified load',()=>dirs(async(c,root)=>{
 const a=await start(c),old=a.generation(),b=await open(c,old,{phase:async p=>{if(p==='after-link')throw Error('injected');}});await assert.rejects(b.handoff(join(root,'destination'),genesis()),/injected/);assert.deepEqual(b.minimumGeneration(),old);await assert.rejects(b.recover(),/stale generation/);assert.equal(b.minimumGeneration().seq,2);await unlink(file(c,2));await assert.rejects(b.recover(),/generation below trusted minimum/);
}));
