import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,readdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openChunkAnchor,openCachedChunkAnchor} from './anchor.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {digest,encode} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const journalKey=await key(44),anchorKey=await key(45),moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
async function config(root){const dir=join(root,'journal'),ad=join(root,'anchor');await mkdir(dir,{mode:0o700});await mkdir(ad,{mode:0o700});return {journal:{dir,key:journalKey,stream:'r44-journal',moduleBytes,moduleHash},anchor:{dir:ad,key:anchorKey,stream:'r44-anchor'},minimumHead:genesis()};}
async function dirs(fn){const a=await mkdtemp(join(tmpdir(),'r44-a-')),b=await mkdtemp(join(tmpdir(),'r44-b-'));try{await fn(await config(a),await config(b));}finally{await rm(a,{recursive:true,force:true});await rm(b,{recursive:true,force:true});}}
const frame=(seq,x=0)=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1,1,1,1]});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function files(a,b){const ns=(await readdir(a)).sort();assert.deepEqual(ns,(await readdir(b)).sort());for(const n of ns)assert.deepEqual(await readFile(join(a,n)),await readFile(join(b,n)));return ns.length;}
test('cached authority preserves all journal and anchor bytes, full replay remains default',()=>dirs(async(a,b)=>{
 const warm=await openCachedChunkAnchor({...a,initialize:true}),full=await openChunkAnchor({...b,initialize:true});assert.equal(full.metrics,undefined);let h=genesis(),last;
 for(let i=1;i<=16;i++){const f=frame(i,(i%4)*8);last=await add(warm,f,h);assert.deepEqual(last,await add(full,f,h));h=last.head;}
 const journalFiles=await files(a.journal.dir,b.journal.dir),anchorFiles=await files(a.anchor.dir,b.anchor.dir);assert.equal(warm.metrics().projectedSamples,64);assert.deepEqual(await warm.recover(),last);assert.equal(warm.metrics().projectedSamples,64);const cold=await openChunkAnchor({...a,minimumHead:h});assert.deepEqual(await cold.recover(),last);console.log(JSON.stringify({frames:16,journalFiles,anchorFiles,projectedSamples:warm.metrics().projectedSamples,reusedRecords:warm.metrics().reusedRecords}));
}));
test('raw successor must be explicitly adopted; warm path rechecks historical objects',()=>dirs(async a=>{
 const warm=await openCachedChunkAnchor({...a,initialize:true}),one=await add(warm,frame(1),genesis()),raw=await createJournal(a.journal),two=await add(raw,frame(2,8),one.head);const p=await warm.recover({allowPending:true});assert.equal(p.pending,true);assert.deepEqual(p.anchoredHead,one.head);await assert.rejects(warm.adopt(one.head,{seq:2,tag:'0'.repeat(64)}),/mismatch/);const adopted=await warm.adopt(one.head,two.head);assert.equal(adopted.pending,false);assert.deepEqual(adopted.snapshot,two.snapshot);const path=join(a.journal.dir,'obj-'+one.indexHash),original=await readFile(path);await writeFile(path,Buffer.concat([original,Buffer.from(' ')]));await assert.rejects(warm.recover(),/object mismatch/);await writeFile(path,original);assert.deepEqual(await warm.recover(),adopted);
}));
test('anchor interruption leaves an explicit pending successor and no silent acknowledgement',()=>dirs(async a=>{
 let fail=false;const warm=await openCachedChunkAnchor({...a,initialize:true,phase:async p=>{if(fail&&p==='before-link')throw Error('injected');}}),one=await add(warm,frame(1),genesis());fail=true;await assert.rejects(add(warm,frame(2,8),one.head),/injected/);assert.deepEqual(warm.minimumHead(),one.head);await assert.rejects(warm.recover(),/length/);const pending=await warm.recover({allowPending:true});fail=false;const two=await warm.adopt(one.head,pending.head);const full=await openChunkAnchor({...a,minimumHead:two.head});assert.deepEqual(await full.recover(),two);
}));
test('cached sessions remember newer authenticated floors on stale CAS and reject rollback',()=>dirs(async a=>{
 const x=await openCachedChunkAnchor({...a,initialize:true}),y=await openChunkAnchor(a),one=await add(y,frame(1),genesis());await assert.rejects(add(x,frame(2),genesis()),/stale anchor/);assert.deepEqual(x.minimumHead(),one.head);await unlink(join(a.journal.dir,'frame-01.json'));await unlink(join(a.anchor.dir,'anchor-01.json'));await assert.rejects(x.recover(),/trusted minimum/);await assert.rejects(openCachedChunkAnchor({...a,minimumHead:one.head}),/trusted minimum/);
}));
