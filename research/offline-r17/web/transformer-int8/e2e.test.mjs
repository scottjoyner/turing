import assert from 'node:assert/strict';import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Dispatcher} from '../dispatch/dispatch.mjs';import {executeAndPublish} from '../completion/journal.mjs';import {genesis,seal,verifyChain} from '../poc009/chain.mjs';import {renderPerspective} from '../integration/perspective.mjs';import {encode,load,digest,fixture} from './weights.mjs';import {reference} from './reference.mjs';
const wasm=async p=>(await WebAssembly.instantiate(await readFile(new URL(p,import.meta.url)))).instance.exports;
const dir=await mkdtemp(join(tmpdir(),'turing-r17-'));let d;
try{
 await writeFile(join(dir,'epoch'),'0\n');d=await Dispatcher.start(dir);
 const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const {result,head}=await executeAndPublish(d,dir,key,'matrix',genesis(),{epoch:d.epoch,r:2,k:2,c:2,a:[1,2,3,4],b:[5,6,7,8]});
 assert.deepEqual(result.output,[19,22,43,50]);await verifyChain(key,'matrix',JSON.parse(await readFile(join(dir,'completions.json'),'utf8')),head);
 const m=await wasm('./model.wasm'),checkpoint=new Uint8Array(await readFile(new URL('./fixture.bin',import.meta.url))),checkpointHash='73bf4cf85c972d2e3de7a596a0c1762957eb3ae539e44e32397525a583f0b088',w=await load(m,checkpoint,checkpointHash);
 const prefix=result.output.map(x=>x%16),tokens=[],generated=[],logits=new Uint8Array(16*16*4),v=new DataView(logits.buffer);
 for(let i=0;i<16;i++){
  const token=i<4?prefix[i]:generated.at(-1);tokens.push(token);const expected=reference(w,tokens),out=m.step(token);assert.equal(out,expected.indexOf(Math.max(...expected)));generated.push(out);
  for(let j=0;j<16;j++){assert.ok(Math.abs(m.logit(j)-expected[j])<.0002);v.setFloat32((i*16+j)*4,m.logit(j),true)}
 }
 const f=await wasm('../poc013/fusion.wasm'),a=await wasm('../affine/affine.wasm'),r=await wasm('../poc012/engine.wasm');
 f.reset();[1,0,0,0,0,1,0,0,0,0,1,0].forEach((x,i)=>f.put_pose(i,x));f.put_depth(0,2);assert.equal(f.fuse(1,1,1,1,0,0,1),1);assert.equal(f.extract_surface(),6);
 a.reset();const node=a.add(-1,1,0,0,-16.5,0,1,0,-16.5,0,0,1,-14),geometry=renderPerspective(f,a,r,node);
 assert.equal(geometry.triangles,12);assert.equal(geometry.pixelWrites,370);const frame=new Uint8Array(r.memory.buffer,r.framebuffer(),65536).slice();assert.equal(new DataView(frame.buffer).getUint32((64*128+64)*4,true),0xff50b070);
 const receipt={schema:'turing/r17/reference',tensor:result.output,checkpointHash,generated,logitsSha256:await digest(logits),geometry,frameSha256:await digest(frame),matrixHead:head};
 const record=await seal(key,'r17',genesis(),new TextEncoder().encode(JSON.stringify(receipt))),trusted={seq:record.seq,tag:record.tag};
 await verifyChain(key,'r17',[record],trusted);await assert.rejects(verifyChain(key,'r17',[{...record,payload:'00'+record.payload.slice(2)}],trusted));
 console.log(JSON.stringify({status:'PASS',receipt,oracleComparisons:256,receiptTamper:'rejected'},null,2));
}finally{d?.close();await rm(dir,{recursive:true,force:true})}
