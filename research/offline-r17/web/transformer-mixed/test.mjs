import assert from 'node:assert/strict';import {test} from 'node:test';import {readFile} from 'node:fs/promises';
import {encode,load,digest,size} from './weights.mjs';import {fixture} from '../transformer-int8/weights.mjs';import {reference} from '../transformer-int8/reference.mjs';
const fresh=async()=>(await WebAssembly.instantiate(await readFile(new URL('./model.wasm',import.meta.url)))).instance.exports;
const randomFixture=seed=>{let x=seed;return Array.from({length:1536},()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return Math.fround(((x>>>0)/4294967296-.5)*.5)})};
for(const [label,seeds,make] of [['calibration',Array.from({length:12},(_,i)=>i+1),fixture],['holdout-sine',Array.from({length:12},(_,i)=>i+101),fixture],['holdout-random',Array.from({length:12},(_,i)=>i+201),randomFixture]])test(label+' mixed precision accuracy',async()=>{
 const m=await fresh();let max=0,implementation=0,agree=0,positions=0;
 for(const seed of seeds){const w=make(seed),b=encode(w),q=await load(m,b,await digest(b)),tokens=[];
  for(let t=0;t<32;t++){tokens.push((t*3+seed)%16);const a=reference(w,tokens),r=reference(q,tokens),best=m.step(tokens.at(-1));assert.equal(best,r.indexOf(Math.max(...r)));positions++;agree+=best===a.indexOf(Math.max(...a));
   for(let j=0;j<16;j++){implementation=Math.max(implementation,Math.abs(m.logit(j)-r[j]));max=Math.max(max,Math.abs(m.logit(j)-a[j]));}}
  assert.equal(m.step(0),-1);m.reset();assert.equal(m.position(),0);assert.ok(Number.isNaN(m.logit(0)));
 }console.log(JSON.stringify({label,positions,comparisons:positions*16,implementation,max,agree,bytes:size}));assert.ok(implementation<.0002);assert.ok(max<.12);assert.throws(()=>m.memory.grow(1));
});
test('malformed checkpoint and incomplete staging leave active model unchanged',async()=>{
 const m=await fresh(),b=encode(fixture(1)),d=await digest(b);await load(m,b,d);const t=m.step(5),l=m.logit(0);m.begin();assert.equal(m.put_fp(0,1),0);assert.equal(m.commit(),-1);assert.equal(m.put_fp(0,NaN),-1);assert.equal(m.put(1024,0),-1);assert.equal(m.put_scale(32,.01),-1);
 for(const [offset,value] of [[0,0],[28,1],[2208,128]]){const x=b.slice();x[offset]=value;await assert.rejects(load(m,x,d),/digest/);await assert.rejects(load(m,x,await digest(x)),/format|weights/)}
 const bad=b.slice();new DataView(bad.buffer).setFloat32(32,NaN,true);await assert.rejects(load(m,bad,await digest(bad)),/weights/);await assert.rejects(load(m,b.slice(1),d),/length/);
 assert.equal(m.position(),1);assert.equal(m.logit(0),l);await load(m,b,d);assert.equal(m.step(5),t);assert.equal(m.logit(0),l);assert.equal(size,3232);
});
