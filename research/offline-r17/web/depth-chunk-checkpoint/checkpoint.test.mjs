import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readFile,writeFile,unlink,symlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis,seal} from '../poc009/chain.mjs';
import {recoverCheckpoint} from './checkpoint.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function dirs(fn){const dir=await mkdtemp(join(tmpdir(),'r43-'));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
async function cold(dir,h,over={}){return recoverCheckpoint({...args(dir),expectedHead:h,...over});}
function parity(check,full){const {metrics,...value}=check;assert.deepEqual(value,full);assert.equal(metrics.projectedSamples,0);return metrics;}
async function files(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,hash(await readFile(join(dir,n)))]));}
test('sixteen prefixes, cross-chunk geometry and empty genesis equal full WASM replay',()=>dirs(async dir=>{
 const j=await createJournal(args(dir));let h=genesis(),last;parity(await cold(dir,h),await j.recover(h));
 for(let i=1;i<=16;i++){const b=frame(i,(i%4)*8,{depth:[1,i%3===0?0:1,1,1]});last=await add(j,b,h);h=last.head;parity(await cold(dir,h),last);}
 const before=await files(dir),c=await cold(dir,h),m=parity(c,await (await createJournal(args(dir))).recover(h));assert.deepEqual(await files(dir),before);assert.equal(m.frameSamples,64);assert.ok(m.uniqueObjects<m.objectReferences);console.log(JSON.stringify({frames:16,...m,voxels:c.snapshot.result.voxels.length,chunks:c.snapshot.result.chunks.length,exact:true}));
}));
test('historical object corruption, rollback, unexpected tail, wrong domain and symlink refuse',()=>dirs(async dir=>{
 const j=await createJournal(args(dir)),one=await add(j,frame(1),genesis()),two=await add(j,frame(2,8),one.head),p=join(dir,'obj-'+one.indexHash),raw=await readFile(p);
 await assert.rejects(cold(dir,one.head),/length/);await assert.rejects(cold(dir,{...two.head,tag:'f'.repeat(64)}),/head mismatch/);await assert.rejects(cold(dir,two.head,{maxChunks:63}),/manifest binding/);await assert.rejects(cold(dir,two.head,{stream:'other'}),/authentication/);await assert.rejects(cold(dir,two.head,{maxEntries:1}),/inventory budget/);
 await writeFile(p,Buffer.concat([raw,Buffer.from(' ')]));await assert.rejects(cold(dir,two.head),/object digest/);await unlink(p);await symlink('obj-'+two.indexHash,p);await assert.rejects(cold(dir,two.head),/ELOOP/);await unlink(p);await writeFile(p,raw);parity(await cold(dir,two.head),two);
 await unlink(join(dir,'frame-02.json'));await assert.rejects(cold(dir,two.head),/length/);
}));
test('all 65536 observations survive exact cold reconstruction with zero projection visits',()=>dirs(async dir=>{
 const j=await createJournal(args(dir));let h=genesis(),last;for(let i=1;i<=16;i++){last=await add(j,frame(i,0,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)}),h);h=last.head;}
 const c=await cold(dir,h),m=parity(c,await j.recover(h));assert.deepEqual(c.snapshot.result.voxels,[[0,0,1,65536]]);assert.equal(m.frameSamples,65536);console.log(JSON.stringify({observations:65536,...m,exact:true}));
}));
test('authenticated but incorrect world binding is refused even with a valid HMAC',()=>dirs(async dir=>{
 const cfg=args(dir),j=await createJournal(cfg),one=await add(j,frame(1),genesis()),p=join(dir,'frame-01.json'),raw=JSON.parse(await readFile(p,'utf8')),payload=JSON.parse(Buffer.from(raw.record.payload,'hex').toString());payload[5]='a'.repeat(64);const record=await seal(cfg.key,cfg.stream,genesis(),new TextEncoder().encode(JSON.stringify(payload)));await writeFile(p,JSON.stringify({record,frame:raw.frame}));await assert.rejects(cold(dir,{seq:1,tag:record.tag}),/world binding/);assert.notEqual(one.head.tag,record.tag);
}));
