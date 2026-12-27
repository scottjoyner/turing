import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {openFencedStore,sealPartitionVector,reducePartitions} from './fence.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const catalogKey=await key(90),stream='r54-catalog';
const full={min:[-2176,-2176,-2176],max:[2176,2176,2176]};
const plane=(seq,z=seq-1,cell=1)=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1)});
const point=(seq,x,cell=1)=>encode({seq,width:1,height:1,fx:1,fy:1,cx:0,cy:0,cell,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1]});
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'r54-'));try{
 const parts=[];
 for(const [i,id] of ['a','b'].entries()){
  const dirs={};for(const name of ['journal','checkpoint','control']){dirs[name]=join(root,id+'-'+name);await mkdir(dirs[name],{mode:0o700});}
  const config={journal:{dir:dirs.journal,key:await key(91+i*2),stream:'r54-'+id,moduleBytes,moduleHash},checkpointDir:dirs.checkpoint,control:{dir:dirs.control,key:await key(92+i*2),stream:'r54-control-'+id},minimumHead:genesis(),minimumGeneration:genesis()};
  const handle=await openFencedStore({...config,initialize:true});parts.push({id,config,handle,tile:[i,0,0],head:genesis()});
 }
 await fn(parts);
}finally{await rm(root,{recursive:true,force:true});}}
async function append(p,f){p.head=(await p.handle.append(f,await digest(f),p.head)).head;}
const descriptors=p=>p.map(x=>({id:x.id,stream:x.config.journal.stream,moduleHash,tile:x.tile,head:x.head,generation:x.handle.generation()}));
const bindings=p=>p.map(x=>({id:x.id,handle:x.handle}));
const sign=(p,cell=1)=>sealPartitionVector({key:catalogKey,stream,cell,partitions:descriptors(p)});
const query=(p,v,region=full,over={})=>reducePartitions({key:catalogKey,stream,vector:v,expectedHead:v.head,bindings:bindings(p),region,...over});
test('two full capacity authenticated partitions and selective query',()=>fixture(async p=>{
 for(const t of p)for(let i=1;i<=16;i++)await append(t,plane(i));
 const v=await sign(p),r=await query(p,v);
 assert.deepEqual([r.occupied,r.observations,r.reads,r.verifiedPartitions,r.intersectingPartitions],[131072,131072,4096,2,2]);
 const q=await query(p,v,{min:[-32,-32,0],max:[32,32,16]});
 assert.deepEqual([q.occupied,q.observations,q.verifiedPartitions,q.intersectingPartitions],[65536,65536,2,1]);
 assert.deepEqual(q.receipts.map(x=>x.observations),[65536,0]);
 assert.deepEqual((await query(p,v,full,{bindings:bindings(p).reverse()})),r);
 console.log(JSON.stringify({frames:32,occupied:r.occupied,observations:r.observations,reads:r.reads,partitions:r.verifiedPartitions,selectiveObservations:q.observations}));
}));
test('half-open signed seam and exact global budget',()=>fixture(async p=>{
 await append(p[0],point(1,127));await append(p[1],point(1,-128));const v=await sign(p);
 const seam={min:[127,0,1],max:[129,1,2]},r=await query(p,v,{...seam,maxReads:2});
 assert.deepEqual([r.occupied,r.observations,r.reads],[2,2,2]);
 assert.equal((await query(p,v,{min:[128,0,1],max:[129,1,2]})).observations,1);
 await assert.rejects(query(p,v,{...seam,maxReads:1}),/budget/);
 assert.equal((await query(p,v,seam)).observations,2);
}));
test('signed manifest tamper, wrong pin, duplicate binding and stale nonintersecting partition',()=>fixture(async p=>{
 await append(p[0],point(1,0));await append(p[1],point(1,0));const v=await sign(p),bad=structuredClone(v);bad.manifest.partitions[1].tile=[2,0,0];
 await assert.rejects(query(p,bad),/manifest binding/);
 await assert.rejects(query(p,v,full,{expectedHead:{seq:1,tag:'f'.repeat(64)}}),/head mismatch/);
 await assert.rejects(query(p,v,full,{bindings:[{id:'a',handle:p[0].handle},{id:'b',handle:p[0].handle}]}),/binding/);
 await append(p[1],point(2,0));await assert.rejects(query(p,v,{min:[0,0,1],max:[1,1,2]}),/stale journal head/);
 const fresh=await sign(p);assert.equal((await query(p,fresh)).observations,3);
}));
test('nonintersecting partition tamper and lock contention refuse complete result, release all locks',()=>fixture(async p=>{
 await append(p[0],point(1,0));await append(p[1],point(1,0));const v=await sign(p),region={min:[0,0,1],max:[1,1,2]};
 const b=p[1],path=join(b.config.checkpointDir,'checkpoint-01-'+b.head.tag+'.bin'),raw=await readFile(path),bad=Buffer.from(raw);bad.writeUInt32LE(2,88);await writeFile(path,bad);
 await assert.rejects(query(p,v,region),/conservation|commitment/);await writeFile(path,raw);
 const lock=await open(join(b.config.control.dir,'.lock'),'r+');
 try{const r=spawnSync('flock',['-n','-x','3'],{stdio:['ignore','ignore','pipe',lock.fd]});assert.equal(r.status,0);await assert.rejects(query(p,v,region),/fence busy/);}finally{await lock.close();}
 assert.equal((await query(p,v,region)).observations,1);
}));
test('common physical scale is enforced even outside requested region',()=>fixture(async p=>{
 await append(p[0],point(1,0));await append(p[1],point(1,0,2));const v=await sign(p);
 await assert.rejects(query(p,v,{min:[0,0,1],max:[1,1,2]}),/cell mismatch/);
}));
