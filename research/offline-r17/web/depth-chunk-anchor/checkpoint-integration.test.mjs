import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,readdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openChunkAnchor,openCachedChunkAnchor,openCheckpointChunkAnchor} from './anchor.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {digest,encode} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const journalKey=await key(45),anchorKey=await key(46),moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
async function config(root){const dir=join(root,'journal'),ad=join(root,'anchor');await mkdir(dir,{mode:0o700});await mkdir(ad,{mode:0o700});return {journal:{dir,key:journalKey,stream:'r45-journal',moduleBytes,moduleHash},anchor:{dir:ad,key:anchorKey,stream:'r45-anchor'},minimumHead:genesis()};}
async function dirs(fn){const roots=[];try{for(let i=0;i<3;i++)roots.push(await mkdtemp(join(tmpdir(),'r45-')));await fn(...await Promise.all(roots.map(config)));}finally{await Promise.all(roots.map(dir=>rm(dir,{recursive:true,force:true})));}}
const frame=(seq,x=0,over={})=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1,1,1,1],...over});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function files(a,b){const ns=(await readdir(a)).sort();assert.deepEqual(ns,(await readdir(b)).sort());for(const n of ns)assert.deepEqual(await readFile(join(a,n)),await readFile(join(b,n)));return ns.length;}
test('all three authority modes publish identical bytes; checkpoint cold appends project only new samples',()=>dirs(async(a,b,c)=>{
 const full=await openChunkAnchor({...a,initialize:true}),warm=await openCachedChunkAnchor({...b,initialize:true});assert.equal(full.metrics,undefined);let h=genesis(),visits=0,last;
 for(let i=1;i<=16;i++){const cold=await openCheckpointChunkAnchor({...c,minimumHead:h,initialize:i===1});assert.equal(cold.metrics().projectedSamples,0);const f=frame(i,(i%4)*8);last=await add(cold,f,h);assert.deepEqual(last,await add(full,f,h));assert.deepEqual(last,await add(warm,f,h));assert.equal(cold.metrics().projectedSamples,4);visits+=cold.metrics().projectedSamples;h=last.head;}
 const journalFiles=await files(a.journal.dir,c.journal.dir),anchorFiles=await files(a.anchor.dir,c.anchor.dir);assert.equal(await files(b.journal.dir,c.journal.dir),journalFiles);assert.equal(await files(b.anchor.dir,c.anchor.dir),anchorFiles);
 const cold=await openCheckpointChunkAnchor({...c,minimumHead:h});assert.deepEqual(await cold.recover(),last);assert.equal(cold.metrics().projectedSamples,0);assert.deepEqual(await (await openChunkAnchor({...c,minimumHead:h})).recover(),last);assert.equal(visits,64);console.log(JSON.stringify({frames:16,journalFiles,anchorFiles,coldAppendVisits:visits,coldRecoverVisits:0,fullReplayBaseline:544}));
}));
test('checkpoint authority validates historical objects and explicit pending adoption across backends',()=>dirs(async a=>{
 const full=await openChunkAnchor({...a,initialize:true}),one=await add(full,frame(1),genesis()),raw=await createJournal(a.journal),two=await add(raw,frame(2,8),one.head);const cold=await openCheckpointChunkAnchor({...a,minimumHead:one.head});await assert.rejects(cold.recover(),/length/);const p=await cold.recover({allowPending:true});assert.equal(p.pending,true);assert.deepEqual(p.anchoredHead,one.head);await assert.rejects(cold.adopt(one.head,{seq:2,tag:'0'.repeat(64)}),/mismatch/);const adopted=await cold.adopt(one.head,two.head);assert.equal(adopted.pending,false);assert.deepEqual(adopted.snapshot,two.snapshot);assert.equal(cold.metrics().projectedSamples,0);
 const path=join(a.journal.dir,'obj-'+one.indexHash),original=await readFile(path);await writeFile(path,Buffer.concat([original,Buffer.from(' ')]));await assert.rejects(cold.recover(),/object digest/);await writeFile(path,original);assert.deepEqual(await cold.recover(),adopted);
}));
test('injected anchor interruption leaves pending successor; cached backend adopts it',()=>dirs(async a=>{
 let fail=false;const cold=await openCheckpointChunkAnchor({...a,initialize:true,phase:async p=>{if(fail&&p==='before-link')throw Error('injected');}}),one=await add(cold,frame(1),genesis());fail=true;await assert.rejects(add(cold,frame(2,8),one.head),/injected/);assert.deepEqual(cold.minimumHead(),one.head);const warm=await openCachedChunkAnchor({...a,minimumHead:one.head});const pending=await warm.recover({allowPending:true});assert.equal(pending.pending,true);const two=await warm.adopt(one.head,pending.head);assert.deepEqual(await cold.recover(),two);assert.equal(cold.metrics().projectedSamples,8);
}));
test('checkpoint authority remembers newer floor after stale CAS and refuses coordinated rollback',()=>dirs(async a=>{
 const cold=await openCheckpointChunkAnchor({...a,initialize:true}),full=await openChunkAnchor(a),one=await add(full,frame(1),genesis());await assert.rejects(add(cold,frame(2),genesis()),/stale anchor/);assert.deepEqual(cold.minimumHead(),one.head);await unlink(join(a.journal.dir,'frame-01.json'));await unlink(join(a.anchor.dir,'anchor-01.json'));await assert.rejects(cold.recover(),/trusted minimum/);await assert.rejects(openCheckpointChunkAnchor({...a,minimumHead:one.head}),/trusted minimum/);
}));
