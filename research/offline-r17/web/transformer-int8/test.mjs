import assert from 'node:assert/strict';import {test} from 'node:test';import {readFile} from 'node:fs/promises';
import {encode,load,digest,fixture,spec} from './weights.mjs';import {reference} from './reference.mjs';
const fresh=async()=>(await WebAssembly.instantiate(await readFile(new URL('./model.wasm',import.meta.url)))).instance.exports;
test('block INT8 transformer vs independent full-prefix reference',async()=>{
 const m=await fresh();let count=0,max=0,quantMax=0,agreement=0,greedy=0;
 assert.equal(m.step(0),-1);
 for(let seed=1;seed<=12;seed++){
  const fp=fixture(seed),bytes=encode(fp),q=await load(m,bytes,await digest(bytes)),tokens=[];
  for(let t=0;t<32;t++){
   const token=(t*3+seed)%16;tokens.push(token);const l=reference(q,tokens),orig=reference(fp,tokens),best=m.step(token);
   assert.equal(best,l.indexOf(Math.max(...l)));greedy++;if(best===orig.indexOf(Math.max(...orig)))agreement++;
   for(let i=0;i<16;i++){const e=Math.abs(m.logit(i)-l[i]);max=Math.max(max,e);assert.ok(e<.0002);quantMax=Math.max(quantMax,Math.abs(m.logit(i)-orig[i]));count++}
  }assert.equal(m.step(0),-1);m.reset();assert.ok(Number.isNaN(m.logit(0)));assert.equal(m.position(),0);
 }
 assert.throws(()=>m.memory.grow(1));console.log(JSON.stringify({comparisons:count,greedy,maxAbsError:max,fp32ReferenceMaxDeviation:quantMax,fp32GreedyAgreement:agreement,positions:greedy,qualityGate:quantMax<.12?"PASS":"FAIL"}));
 if(process.env.TURING_REQUIRE_FP32_PARITY==='1')assert.ok(quantMax<.12,'FP32 deviation exceeds exploratory 0.12 gate');
});
test('strict checkpoint validation and staging preserves active model',async()=>{
 const m=await fresh(),b=encode(fixture(1)),d=await digest(b);await load(m,b,d);const t=m.step(5),l=m.logit(0);
 m.begin();assert.equal(m.put(0,1),0);assert.equal(m.commit(),-1);assert.equal(m.put(0,-128),-1);assert.equal(m.put_scale(0,NaN),-1);assert.equal(m.put_scale(0,0),-1);assert.equal(m.put_scale(48,.01),-1);
 const bad=b.slice();bad[0]^=1;await assert.rejects(load(m,bad,d),/digest/);await assert.rejects(load(m,bad,await digest(bad)),/format/);
 const invalid=b.slice();new DataView(invalid.buffer).setFloat32(32,NaN,true);await assert.rejects(load(m,invalid,await digest(invalid)),/weights/);
 const badq=b.slice();badq[224]=128;await assert.rejects(load(m,badq,await digest(badq)),/weights/);await assert.rejects(load(m,b.slice(1),d),/length/);
 assert.equal(m.position(),1);assert.equal(m.logit(0),l);await load(m,b,d);assert.equal(m.step(5),t);assert.equal(m.logit(0),l);
 assert.equal(b.length,1760);assert.equal(m.count(),1536);assert.equal(m.blocks(),48);
});
test('position, zero blocks and extreme admitted scales',async()=>{
 const m=await fresh(),w=new Array(spec.count).fill(0);w[128]=2;w[137]=2;w[1408]=2;w[1417]=2;
 const b=encode(w);await load(m,b,await digest(b));assert.equal(m.step(7),0);assert.equal(m.step(7),1);m.reset();assert.equal(m.step(7),0);
 const extreme=encode(new Array(spec.count).fill(2));await load(m,extreme,await digest(extreme));for(let i=0;i<32;i++){assert.ok(m.step(i%16)>=0);for(let j=0;j<16;j++)assert.ok(Number.isFinite(m.logit(j)))}
});
