import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {encode,load,digest,quantize} from './weights.mjs';
import {calibration,holdout,stress} from './fixtures.mjs';
import {reference} from '../transformer-int8/reference.mjs';
const fresh=async()=>(await WebAssembly.instantiate(await readFile(new URL('./model.wasm',import.meta.url)))).instance.exports;
const POLICY=1; // calibration: smallest mean size passing 0.12 and >=98% greedy agreement; ties choose lower index
const argmax=v=>v.indexOf(Math.max(...v));
for(const [label,make,free] of [['calibration',calibration,false],['independent-holdout',holdout,true],['r19-stress-replay',stress,true]])test(label+' adaptive precision',async()=>{
 const m=await fresh();let max=0,delta=0,agree=0,greedy=0,ties=0,comparisons=0,total=0,bytes=0,minBytes=Infinity,maxBytes=0,blocks8=0,blocks16=0,idx=0;
 for(const w of make()){
  const b=encode(w,POLICY),quant=quantize(w,POLICY),q=await load(m,b,await digest(b));assert.deepEqual(q,quant.decoded);assert.equal(m.packed_bytes(),b.length-416);
  bytes+=b.length;minBytes=Math.min(minBytes,b.length);maxBytes=Math.max(maxBytes,b.length);blocks8+=quant.blocks.filter(x=>x.width===1).length;blocks16+=quant.blocks.filter(x=>x.width===2).length;
  const prefix=[],tokens=[],record=[];let next=label==='r19-stress-replay'?3:idx%16;
  for(let t=0;t<32;t++){
   const token=free?next:(t*3+idx)%16;prefix.push(token);tokens.push(token);const best=m.step(token),r=reference(q,prefix),fp=reference(w,prefix),logits=Array.from({length:16},(_,i)=>m.logit(i));
   assert.ok(logits.every(Number.isFinite));const err=Math.max(...logits.map((v,i)=>Math.abs(v-r[i])));max=Math.max(max,err);delta=Math.max(delta,...logits.map((v,i)=>Math.abs(v-fp[i])));
   if(best===argmax(r))greedy++;else{assert.ok(Math.max(...r)-r[best]<=2*err,'non-near-tie greedy mismatch');ties++;}agree+=best===argmax(fp);next=best;record.push([best,logits]);comparisons+=16;total++;
  }
  assert.equal(m.position(),32);assert.equal(m.step(0),-1);m.reset();assert.equal(m.position(),0);assert.ok(Number.isNaN(m.logit(0)));
  for(const [i,t] of tokens.entries()){assert.equal(m.step(t),record[i][0]);assert.deepEqual(Array.from({length:16},(_,j)=>m.logit(j)),record[i][1]);}idx++;
 }
 assert.throws(()=>m.memory.grow(1));assert.ok(max<.0002);
 assert.equal(greedy,total,"exact dequantized greedy parity");if(label==="calibration")assert.ok(agree/total>=.98);
 console.log(JSON.stringify({label,comparisons,total,max,delta,agree,greedy,ties,blocks8,blocks16,meanBytes:bytes/idx,minBytes,maxBytes,quality:delta<.12?'PASS':'FAIL'}));
 assert.ok(delta<.12,'strict FP32 deviation '+delta);
});
test('checkpoint structural validation, snapshot and transactional admission',async()=>{
 const m=await fresh(),b=encode(holdout()[0],POLICY),d=await digest(b);assert.equal(m.step(0),-1);await load(m,b,d);const token=m.step(5),logit=m.logit(0),packed=m.packed_bytes();
 m.begin();assert.equal(m.block(0,1),-1);assert.equal(m.block(1,NaN),-1);assert.equal(m.block(1,.01),0);assert.equal(m.put(-128),-1);assert.equal(m.put(127),0);assert.equal(m.block(2,.00001),-1);assert.equal(m.commit(),-1);
 for(const [offset,value] of [[0,0],[28,1],[32,3],[33,1]]){const x=b.slice();x[offset]=value;await assert.rejects(load(m,x,d),/digest/);await assert.rejects(load(m,x,await digest(x)),/format|block/);}
 const nan=b.slice();new DataView(nan.buffer).setFloat32(36,NaN,true);await assert.rejects(load(m,nan,await digest(nan)),/block/);
 const bad=b.slice(),v=new DataView(bad.buffer);if(b[32]===1)v.setInt8(416,-128);else v.setInt16(416,-32768,true);await assert.rejects(load(m,bad,await digest(bad)),/weight/);
 for(const x of [b.slice(0,-1),new Uint8Array([...b,0])])await assert.rejects(load(m,x,await digest(x)),/length|block|trailing/);
 assert.equal(m.position(),1);assert.equal(m.logit(0),logit);assert.equal(m.packed_bytes(),packed);
 const mutable=b.slice(),pending=load(m,mutable,d);mutable.fill(0);await pending;assert.equal(m.step(5),token);assert.equal(m.logit(0),logit);
 assert.throws(()=>encode(holdout()[0],'1'),/policy/);
});
