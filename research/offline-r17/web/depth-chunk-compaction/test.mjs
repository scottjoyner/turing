import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,unlink,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compact} from './compact.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r40-'));try{const src=join(root,'src'),dst=join(root,'dst');await mkdir(src,{mode:0o700});await mkdir(dst,{mode:0o700});await fn(src,dst);}finally{await rm(root,{recursive:true,force:true});}}
const add=async(j,b,h)=>j.append(b,await digest(b),h);
const copy=(src,dst,h,over={})=>compact({source:args(src),destinationParent:dst,trustedHead:h,...over});
const fileMap=async d=>Object.fromEntries(await Promise.all((await readdir(d)).sort().map(async n=>[n,(await readFile(join(d,n))).toString('base64')])));
test('historical reachability, orphan exclusion, exact byte copy and further append',()=>dirs(async(src,dst)=>{
 const j=await createJournal(args(src));let h=genesis(),last;for(let i=1;i<=8;i++){last=await add(j,frame(i,(i%3)*8),h);h=last.head;}
 // A failed publication leaves real staged objects which no committed index references.
 const failing=await createJournal({...args(src),phase:async p=>{if(p==='objects-synced')throw Error('injected');}});await assert.rejects(add(failing,frame(9,40),h),/injected/);
 await writeFile(join(src,'.pending-test'),'abandoned');const original=await fileMap(src),r=await copy(src,dst,h),target=await createJournal(args(r.directory));
 assert.ok(r.omittedObjects>0);assert.equal(r.omittedOther,1);assert.equal(r.records,8);assert.deepEqual(await target.recover(h),last);assert.deepEqual(await fileMap(src),original);
 const retained=await fileMap(r.directory);for(const [name,bytes] of Object.entries(retained))assert.equal(bytes,original[name]);assert.equal(Object.keys(retained).length,r.records+r.reachableObjects);
 const next=await add(target,frame(9,32),h);assert.equal(next.head.seq,9);assert.deepEqual(await j.recover(h),last);console.log(JSON.stringify({records:r.records,retained:r.reachableObjects,orphans:r.omittedObjects,other:r.omittedOther,copiedBytes:r.copiedBytes}));
}));
test('pending successor, stale floor, tampered historical object and missing index refuse compaction',()=>dirs(async(src,dst)=>{
 const j=await createJournal(args(src)),one=await add(j,frame(1),genesis()),two=await add(j,frame(2,8),one.head);
 await assert.rejects(copy(src,dst,one.head),/length/);await assert.rejects(copy(src,dst,{...two.head,tag:'f'.repeat(64)}),/trusted head/);
 const p=join(src,'obj-'+one.indexHash),b=await readFile(p);await writeFile(p,Buffer.concat([b,Buffer.from(' ')]));await assert.rejects(copy(src,dst,two.head),/object mismatch/);await writeFile(p,b);await unlink(p);await assert.rejects(copy(src,dst,two.head),/ENOENT/);assert.deepEqual(await readdir(dst),[]);
}));
test('inventory limit, symlink orphan exclusion and destination isolation',()=>dirs(async(src,dst)=>{
 const j=await createJournal(args(src)),one=await add(j,frame(1),genesis());await symlink(join(src,'frame-01.json'),join(src,'obj-'+'f'.repeat(64)));
 await assert.rejects(copy(src,dst,one.head,{maxEntries:1}),/inventory capacity/);await assert.rejects(copy(src,src,one.head),/inside source/);await assert.rejects(copy(src,dst,one.head,{maxEntries:4097}),/budget/);
 const r=await copy(src,dst,one.head);assert.equal(r.omittedObjects,1);assert.deepEqual(await (await createJournal(args(r.directory))).recover(one.head),one);
}));
test('empty journal compacts without treating stray objects as admitted state',()=>dirs(async(src,dst)=>{
 await writeFile(join(src,'obj-'+'a'.repeat(64)),'orphan');const r=await copy(src,dst,genesis());assert.equal(r.records,0);assert.equal(r.reachableObjects,0);assert.equal(r.omittedObjects,1);assert.deepEqual(await readdir(r.directory),[]);assert.deepEqual((await (await createJournal(args(r.directory))).recover(genesis())).head,genesis());
}));
test('full resident capacity compacts all historical chunk objects without losing seam geometry',()=>dirs(async(src,dst)=>{
 const j=await createJournal(args(src));let h=genesis(),last;
 for(let i=1;i<=8;i++){last=await add(j,frame(i,0,{width:64,height:64,fx:i,fy:i,cx:0,cy:0,pose:[1,0,0,0,0,1,0,0,0,0,1,-1],depth:new Array(4096).fill(i)}),h);h=last.head;}
 await writeFile(join(src,'obj-'+'e'.repeat(64)),'unreachable');const r=await copy(src,dst,h);
 assert.equal(r.reachableObjects,520);assert.equal(r.omittedObjects,1);assert.equal(last.snapshot.result.voxels.length,32768);assert.equal(last.snapshot.result.edges.length,112);assert.deepEqual(await (await createJournal(args(r.directory))).recover(h),last);assert.equal((await readdir(src)).length,529);
 console.log(JSON.stringify({chunks:64,voxels:32768,edges:112,faces:last.snapshot.result.faces.length,retained:r.reachableObjects,copiedBytes:r.copiedBytes}));
}));
