import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openFencedStore} from './fence.mjs';
import {createWorld} from '../depth-large/world.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [jk,ck]=await Promise.all([key(55),key(56)]);
const full={min:[-128,-128,-128],max:[128,128,128]};
const frame=(seq,z=seq-1)=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1)});
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r53-cache-'));try{for(const n of ['journal','cp','control','next','nextcp'])await mkdir(join(root,n),{mode:0o700});const c={journal:{dir:join(root,'journal'),key:jk,stream:'r53-journal',moduleBytes,moduleHash},checkpointDir:join(root,'cp'),control:{dir:join(root,'control'),key:ck,stream:'r53-control'},minimumHead:genesis(),minimumGeneration:genesis()};await fn(c,{journalDir:join(root,'next'),checkpointDir:join(root,'nextcp')});}finally{await rm(root,{recursive:true,force:true});}}
const start=c=>openFencedStore({...c,initialize:true});
const add=async(a,h,f)=>a.append(f,await digest(f),h);
const openNext=(c,d,h,g)=>openFencedStore({...c,journal:{...c.journal,dir:d.journalDir},checkpointDir:d.checkpointDir,minimumHead:h,minimumGeneration:g});
async function copy(c,d){for(const n of await readdir(c.journal.dir))if(/^frame-/.test(n))await copyFile(join(c.journal.dir,n),join(d.journalDir,n));}
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
function oracle(rows,{min,max}){let n=0,m=0;for(const r of rows)if(r.slice(0,3).every((x,i)=>x>=min[i]&&x<max[i])){n++;m+=r[3];}return [n,m];}
test('full capacity, 64 seeded queries, exact cache binding and immutable results',()=>dirs(async c=>{
 const a=await start(c),g=a.generation(),w=await createWorld(moduleBytes,moduleHash);let h=genesis();for(let i=1;i<=16;i++){const f=frame(i);h=(await add(a,h,f)).head;await w.append(f,await digest(f));}
 const before=await hashes(c.journal.dir),beforeCP=await hashes(c.checkpointDir),first=await a.reduceRegion(full,h,g);assert.equal(first.cacheHit,false);assert.deepEqual([first.occupied,first.observations],[65536,65536]);assert.equal(first.metrics.prefixReads,2048);
 const rows=w.voxels();let seed=5301,reads=0,hits=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 for(let i=0;i<64;i++){const min=[rand(80)-40,rand(80)-40,rand(24)-4],b={min,max:min.map(x=>x+1+rand(16))},r=await a.reduceRegion(b,h,g);assert.deepEqual([r.occupied,r.observations],oracle(rows,b));assert.equal(r.cacheHit,true);assert.deepEqual(r.generation,g);hits++;reads+=r.metrics.prefixReads+r.metrics.rawCounterReads;}
 first.head.tag='f'.repeat(64);first.generation.tag='f'.repeat(64);assert.equal((await a.reduceRegion(full,h,g)).observations,65536);assert.deepEqual(await hashes(c.journal.dir),before);assert.deepEqual(await hashes(c.checkpointDir),beforeCP);console.log(JSON.stringify({frames:16,voxels:65536,holdouts:64,cacheHits:hits,holdoutReads:reads,fullReads:2048}));
}));
test('same-generation appends invalidate cache and stale peer cannot read',()=>dirs(async c=>{
 const a=await start(c),g=a.generation(),one=await add(a,genesis(),frame(1)),b=await openFencedStore({...c,minimumHead:one.head,minimumGeneration:g});
 assert.equal((await a.reduceRegion(full,one.head,g)).cacheHit,false);assert.equal((await b.reduceRegion(full,one.head,g)).cacheHit,false);const two=await add(a,one.head,frame(2));await assert.rejects(a.reduceRegion(full,one.head,g),/stale journal head/);await assert.rejects(b.reduceRegion(full,one.head,g),/length/);
 const r=await a.reduceRegion(full,two.head,g);assert.equal(r.cacheHit,false);assert.equal(r.observations,8192);assert.equal((await a.reduceRegion(full,two.head,g)).cacheHit,true);await assert.rejects(a.reduceRegion(full,two.head,genesis()),/stale requested generation/);
}));
test('handoff retires cached source, destination must rebuild',()=>dirs(async(c,d)=>{
 const a=await start(c),g=a.generation(),one=await add(a,genesis(),frame(1));await a.reduceRegion(full,one.head,g);await copy(c,d);const out=await a.handoff(d,one.head);await assert.rejects(a.reduceRegion(full,one.head,g),/stale generation/);assert.deepEqual(a.minimumGeneration(),out.generation);
 const b=await openNext(c,d,one.head,out.generation),r=await b.reduceRegion(full,one.head,out.generation);assert.equal(r.cacheHit,false);assert.equal(r.observations,4096);assert.equal((await b.reduceRegion(full,one.head,out.generation)).cacheHit,true);
}));
test('cache hit still authenticates disk, and failed publication requires explicit adoption',()=>dirs(async c=>{
 let inject=false;const a=await start({...c,journal:{...c.journal,phase:async p=>{if(inject&&p==='after-link')throw Error('injected');}}}),g=a.generation(),one=await add(a,genesis(),frame(1));await a.reduceRegion(full,one.head,g);
 const path=join(c.checkpointDir,'checkpoint-01-'+one.head.tag+'.bin'),old=await readFile(path),bad=Buffer.from(old);bad.writeUInt32LE(2,88);await writeFile(path,bad);await assert.rejects(a.reduceRegion(full,one.head,g),/conservation|commitment/);await writeFile(path,old);assert.equal((await a.reduceRegion(full,one.head,g)).cacheHit,true);
 inject=true;await assert.rejects(add(a,one.head,frame(2)),/injected/);await assert.rejects(a.reduceRegion(full,one.head,g),/length/);const p=await a.inspectPending();await a.adopt(one.head,p.head);const r=await a.reduceRegion(full,p.head,g);assert.equal(r.cacheHit,false);assert.equal(r.observations,8192);
 await assert.rejects(a.reduceRegion({...full,maxReads:1},p.head,g),/budget/);assert.equal((await a.reduceRegion(full,p.head,g)).cacheHit,true);
}));
