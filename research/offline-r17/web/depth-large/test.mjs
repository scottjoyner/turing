import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorld,LIMITS} from './world.mjs';
import {createJournal} from './journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(48),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const config=dir=>({dir,key,stream:'r48-test',moduleBytes,moduleHash});
const plane=(seq,z)=>encode({seq,width:64,height:64,fx:1,fy:1,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1)});
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function dirs(fn){const d=await mkdtemp(join(tmpdir(),'r48-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
test('128 chunks and 65536 occupied voxels persist and recover at full frame capacity',()=>dirs(async d=>{
 const j=await createJournal(config(d));let h=genesis(),last;for(let i=1;i<=16;i++){last=await add(j,plane(i,i-1),h);h=last.head;assert.equal(last.state.occupied,4096*i);assert.equal(last.state.observations,4096*i);}
 assert.equal(last.state.chunks,128);assert.equal(last.state.chunkPayloadBytes,262144);assert.deepEqual(await (await createJournal(config(d))).recover(h),last);await assert.rejects(add(j,plane(16,16),h),/capacity/);const files=await readdir(d);assert.equal(files.length,16);let diskBytes=0;for(const f of files)diskBytes+=(await readFile(join(d,f))).length;console.log(JSON.stringify({frames:16,chunks:128,occupied:65536,observations:65536,chunkPayloadBytes:262144,diskBytes}));
}));
test('capacity refusal preserves previous authenticated state and files',()=>dirs(async d=>{
 const j=await createJournal(config(d)),one=await add(j,plane(1,0),genesis()),two=await add(j,plane(2,8),one.head),before=await readdir(d);await assert.rejects(add(j,plane(3,16),two.head),/chunk capacity/);assert.deepEqual(await readdir(d),before);assert.deepEqual(await j.recover(two.head),two);await assert.rejects((await createJournal({...config(d),maxChunks:127})).recover(two.head),/replay binding/);const three=await add(j,plane(3,1),two.head);assert.equal(three.state.chunks,128);assert.equal(three.state.occupied,12288);
}));
test('signed coordinates and seeded binary-exact FP64 oracle across successive states',async()=>{
 let seed=4801,comparisons=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
 for(let s=0;s<4;s++){const w=await createWorld(moduleBytes,moduleHash),map=new Map();for(let i=1;i<=8;i++){const tx=rand(65)-32,ty=rand(65)-32,tz=rand(17)-8,rot=rand(2),depth=Array.from({length:16},()=>rand(9)*.5),pose=rot?[0,-1,0,tx,1,0,0,ty,0,0,1,tz]:[1,0,0,tx,0,1,0,ty,0,0,1,tz];const f=encode({seq:i,width:4,height:4,fx:4,fy:4,cx:1.5,cy:1.5,cell:1,pose,depth});await add(w,f);for(let y=0;y<4;y++)for(let x=0;x<4;x++){const d=depth[y*4+x];if(!d)continue;const a=(x-1.5)*d/4,b=(y-1.5)*d/4,p=[Math.floor(tx+(rot?-b:a)),Math.floor(ty+(rot?a:b)),Math.floor(tz+d)],k=p.join(',');map.set(k,(map.get(k)||0)+1);assert.ok(w.countAt(...p)>=map.get(k));}const expected=[...map].map(([k,n])=>[...k.split(',').map(Number),n]).sort(order);assert.deepEqual(w.voxels().sort(order),expected);comparisons+=expected.length;}}
 assert.equal(LIMITS.chunks*LIMITS.bytesPerChunk,262144);console.log(JSON.stringify({series:4,frames:32,voxelComparisons:comparisons}));
});
test('pending publication explicit recovery, historical tamper and stale refusal',()=>dirs(async d=>{
 let fail=false;const j=await createJournal({...config(d),phase:async p=>{if(fail&&p==='after-link')throw Error('injected');}}),one=await add(j,plane(1,0),genesis());fail=true;await assert.rejects(add(j,plane(2,1),one.head),/injected/);await assert.rejects(j.recover(one.head),/length/);const p=await j.recover(one.head,{allowPending:true});assert.equal(p.pending,true);assert.equal(p.state.occupied,8192);const two=await j.recover(p.head);assert.equal(two.pending,false);const path=join(d,'frame-01.json'),raw=await readFile(path,'utf8'),bad=JSON.parse(raw);bad.record.tag='f'.repeat(64);await writeFile(path,JSON.stringify(bad));await assert.rejects(j.recover(two.head),/authentication/);await writeFile(path,raw);assert.deepEqual(await j.recover(two.head),two);
}));
test('widened counter, caller isolation and competing writers',()=>dirs(async d=>{
 const w=await createWorld(moduleBytes,moduleHash);for(let i=1;i<=16;i++){const b=encode({seq:i,width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth:Array(4096).fill(1)});await w.append(b,await digest(b));}assert.deepEqual(w.voxels(),[[0,0,1,65536]]);assert.equal(w.snapshot().observations,65536);assert.throws(()=>w.countAt(128,0,0),/coordinate/);
 const a=await createJournal(config(d)),b=await createJournal(config(d)),first=plane(1,0),hash=await digest(first),pending=a.append(first,hash,genesis());first.fill(0);await assert.rejects(a.recover(genesis()),/busy/);const other=add(b,plane(1,8),genesis()),results=await Promise.allSettled([pending,other]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const winner=results.find(r=>r.status==='fulfilled').value;assert.deepEqual(await a.recover(winner.head),winner);assert.equal((await readdir(d)).length,1);
}));
