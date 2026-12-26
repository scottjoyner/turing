import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openFencedChunkAnchor} from './fence.mjs';
import {openChunkAnchor} from '../depth-chunk-anchor/anchor.mjs';
import {frame} from '../depth-chunk-anchor/fixture.mjs';
import {genesis} from '../poc009/chain.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {cfg} from './fixture.mjs';
const add=async(j,b,h)=>j.append(b,await digest(b),h);
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r47-'));try{const c=cfg(root);for(const dir of [c.journal.dir,c.anchor.dir,c.control.dir])await mkdir(dir,{mode:0o700});await openChunkAnchor({...c,minimumHead:genesis(),initialize:true});await fn(c,root);}finally{await rm(root,{recursive:true,force:true});}}
const start=c=>openFencedChunkAnchor({...c,minimumHead:genesis(),minimumGeneration:genesis(),initialize:true});
const reopen=(c,h,g)=>openFencedChunkAnchor({...c,minimumHead:h,minimumGeneration:g});
const move=async(a,root,h,n)=>{const parent=join(root,'compact-'+n);await mkdir(parent,{mode:0o700});return a.compactHandoff(parent,h);};
async function snapshot(dir){const ns=(await readdir(dir)).sort();return Promise.all(ns.map(async n=>[n,await readFile(join(dir,n),'utf8')]));}
test('successful handoff preserves bound token while advancing observed floor',()=>dirs(async(c,root)=>{
 const a=await start(c),one=await add(a,frame(1),genesis()),old=a.generation(),out=await move(a,root,one.head,1);assert.equal(out.generation.seq,2);assert.deepEqual(a.generation(),old);assert.deepEqual(a.minimumGeneration(),out.generation);const floor=a.minimumGeneration();floor.tag='0'.repeat(64);assert.deepEqual(a.minimumGeneration(),out.generation);
 const dest={...c,journal:{...c.journal,dir:out.directory}},next=await reopen(dest,one.head,out.generation);assert.deepEqual(next.minimumGeneration(),out.generation);assert.deepEqual(await next.recover(),one);assert.equal((await add(next,frame(2,8),one.head)).head.seq,2);
}));
test('observed floor never decreases across stale refusal and restored control history',()=>dirs(async(c,root)=>{
 const a=await start(c),one=await add(a,frame(1),genesis()),old=a.generation(),b=await reopen(c,one.head,old),out=await move(a,root,one.head,1),before=await snapshot(c.journal.dir);await assert.rejects(b.recover(),/stale generation/);assert.deepEqual(b.minimumGeneration(),out.generation);assert.deepEqual(b.generation(),old);
 const p=join(c.control.dir,'generation-02.json'),receipt=await readFile(p);await unlink(p);await assert.rejects(b.recover(),/trusted minimum/);await assert.rejects(a.recover(),/trusted minimum/);assert.deepEqual(b.minimumGeneration(),out.generation);assert.deepEqual(await snapshot(c.journal.dir),before);
 await writeFile(p,receipt);await assert.rejects(b.recover(),/stale generation/);const dest={...c,journal:{...c.journal,dir:out.directory}};assert.deepEqual(await (await reopen(dest,one.head,b.minimumGeneration())).recover(),one);
}));
test('old handles observe multiple verified generations without rebinding writer identity',()=>dirs(async(c,root)=>{
 const a=await start(c),one=await add(a,frame(1),genesis()),g1=a.generation(),b=await reopen(c,one.head,g1),out=await move(a,root,one.head,1),dest={...c,journal:{...c.journal,dir:out.directory}},next=await reopen(dest,one.head,out.generation),two=await add(next,frame(2,8),one.head),third=await move(next,root,two.head,2);
 await assert.rejects(b.recover(),/stale generation/);assert.deepEqual(b.minimumGeneration(),third.generation);assert.deepEqual(b.generation(),g1);assert.equal(third.generation.seq,3);assert.deepEqual(next.minimumGeneration(),third.generation);
 const final={...c,journal:{...c.journal,dir:third.directory}},fresh=await reopen(final,two.head,third.generation);assert.deepEqual(await fresh.recover(),two);await assert.rejects(reopen(final,two.head,out.generation),/stale generation/);
}));
test('unverified control bytes cannot advance the retained generation floor',()=>dirs(async(c,root)=>{
 const a=await start(c),one=await add(a,frame(1),genesis()),old=a.generation(),b=await reopen(c,one.head,old),out=await move(a,root,one.head,1),p=join(c.control.dir,'generation-02.json'),raw=await readFile(p,'utf8'),bad=JSON.parse(raw);bad.tag='f'.repeat(64);await writeFile(p,JSON.stringify(bad));await assert.rejects(b.recover(),/authentication/);assert.deepEqual(b.minimumGeneration(),old);await writeFile(p,raw);await assert.rejects(b.recover(),/stale generation/);assert.deepEqual(b.minimumGeneration(),out.generation);
}));
test('an exception after durable generation publication still retains the new floor',()=>dirs(async(c,root)=>{
 const a=await start(c),one=await add(a,frame(1),genesis()),old=a.generation(),b=await openFencedChunkAnchor({...c,minimumHead:one.head,minimumGeneration:old,phase:async p=>{if(p==='after-sync')throw Error('injected after-sync');}});
 await assert.rejects(move(b,root,one.head,1),/injected after-sync/);assert.equal(b.minimumGeneration().seq,2);assert.deepEqual(b.generation(),old);const receipt=JSON.parse(await readFile(join(c.control.dir,'generation-02.json'),'utf8'));assert.deepEqual(b.minimumGeneration(),{seq:receipt.seq,tag:receipt.tag});await assert.rejects(b.recover(),/stale generation/);
}));
