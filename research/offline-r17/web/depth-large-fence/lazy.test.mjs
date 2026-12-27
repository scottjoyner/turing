import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openFencedStore,sealPartitionVector,reducePartitions} from './fence.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const full={min:[-128,-128,-128],max:[128,128,128]},region={min:[0,0,1],max:[1,1,2]};
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'r55-'));try{const parts=[];for(let i=0;i<2;i++){
 const id=String(i),j=join(root,id+'j'),c=join(root,id+'c'),g=join(root,id+'g');for(const p of [j,c,g])await mkdir(p,{mode:0o700});
 const config={journal:{dir:j,key:await key(101+2*i),stream:'lazy-j'+id,moduleBytes,moduleHash},checkpointDir:c,control:{dir:g,key:await key(102+2*i),stream:'lazy-g'+id},minimumHead:genesis(),minimumGeneration:genesis()};
 const handle=await openFencedStore({...config,initialize:true}),f=encode({seq:1,width:1,height:1,fx:1,fy:1,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth:[1]}),head=(await handle.append(f,await digest(f),genesis())).head;
 parts.push({id,config,handle,head,generation:handle.generation()});
 }const k=await key(110),stream='lazy-catalog',vector=await sealPartitionVector({key:k,stream,cell:1,partitions:parts.map((p,i)=>({id:p.id,stream:p.config.journal.stream,moduleHash,tile:[i,0,0],head:p.head,generation:p.generation}))});
 const query=()=>reducePartitions({key:k,stream,vector,expectedHead:vector.head,bindings:parts.map(p=>({id:p.id,handle:p.handle})),region});
 await fn(parts,query);
 }finally{await rm(root,{recursive:true,force:true});}}
test('selective query authenticates both partitions but only warms intersecting cache',()=>fixture(async(p,q)=>{
 const r=await q();assert.deepEqual([r.occupied,r.observations,r.verifiedPartitions,r.intersectingPartitions],[1,1,2,1]);
 assert.equal((await p[0].handle.reduceRegion(full,p[0].head,p[0].generation)).cacheHit,true);
 assert.equal((await p[1].handle.reduceRegion(full,p[1].head,p[1].generation)).cacheHit,false);
 assert.equal((await p[1].handle.reduceRegion(full,p[1].head,p[1].generation)).cacheHit,true);
}));
test('nonintersecting cold partition still refuses tampered checkpoint and no aggregate escapes',()=>fixture(async(p,q)=>{
 const b=p[1],path=join(b.config.checkpointDir,'checkpoint-01-'+b.head.tag+'.bin'),raw=await readFile(path),bad=Buffer.from(raw);bad.writeUInt32LE(2,88);await writeFile(path,bad);
 await assert.rejects(q(),/conservation|commitment/);await writeFile(path,raw);
 assert.equal((await q()).observations,1);
 assert.equal((await b.handle.reduceRegion(full,b.head,b.generation)).cacheHit,false);
}));
