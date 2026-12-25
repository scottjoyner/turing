import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createSession} from './session.mjs';
import {encode,digest,quantize} from './weights.mjs';
import {random,stress} from './fixtures.mjs';
import {reference} from '../transformer-int8/reference.mjs';
const binary=new Uint8Array(await readFile(new URL('./model.wasm',import.meta.url))),moduleHash=await digest(binary);
const argsFor=async w=>{const checkpoint=encode(w,1);return {moduleBytes:binary,moduleHash,checkpoint,checkpointHash:await digest(checkpoint)}};
const argmax=v=>v.indexOf(Math.max(...v));
async function evaluate(w,prompt){
 const args=await argsFor(w),s=await createSession(args),n=33-prompt.length,q=quantize(w,1).decoded;
 const a=s.generate(prompt,n),p=prompt.slice(),fp=prompt.slice();
 let max=0,delta=0,oracle=0,same=0,free=0,first=null,ties=0;
 for(let i=0;i<n;i++){
  const r=reference(q,p),original=reference(w,p),independent=argmax(reference(w,fp)),best=a.tokens[i];
  const e=Math.max(...a.logits[i].map((x,j)=>Math.abs(x-r[j])));
  max=Math.max(max,e);delta=Math.max(delta,...a.logits[i].map((x,j)=>Math.abs(x-original[j])));
  if(best===argmax(r))oracle++;else{assert.ok(Math.max(...r)-r[best]<=2*e,'non-near-tie oracle mismatch');ties++;}
  same+=best===argmax(original);free+=best===independent;if(first===null&&best!==independent)first=i;
  p.push(best);fp.push(independent);
 }
 assert.equal(a.consumed,32);assert.deepEqual(s.generate(prompt,n),a);assert.equal(s.packedBytes,args.checkpoint.length-416);
 return {n,max,delta,oracle,same,free,first,ties};
}
for(const [label,fixtures] of [['fresh-holdout',Array.from({length:24},(_,i)=>random(801+i,[.25,.5,1,2][i%4]))],['historical-stress',stress()]])test(label+' adaptive session trajectories',async()=>{
 let positions=0,max=0,delta=0,oracle=0,same=0,free=0,exact=0,ties=0;const divergence=[];
 for(const [i,w] of fixtures.entries()){
  const prompt=label==='historical-stress'?[3]:Array.from({length:1+i%4},(_,j)=>(801+i+j*7)%16),r=await evaluate(w,prompt);
  positions+=r.n;max=Math.max(max,r.max);delta=Math.max(delta,r.delta);oracle+=r.oracle;same+=r.same;free+=r.free;exact+=r.first===null;ties+=r.ties;divergence.push(r.first);
 }
 console.log(JSON.stringify({label,positions,comparisons:positions*16,max,delta,oracle,same,free,exact,sequences:fixtures.length,ties,divergence}));
 assert.ok(max<.0002);assert.ok(delta<.12);assert.equal(oracle,positions,'exact dequantized oracle');
});
test('trusted binary admission and independent sessions',async()=>{
 const args=await argsFor(random(901,.25)),other=await argsFor(random(902,2)),s=await createSession(args),t=await createSession(other),before=s.generate([3,7],5),expected=t.generate([1],8);
 assert.notEqual(s.checkpointHash,t.checkpointHash);assert.deepEqual(s.generate([3,7],5),before);assert.deepEqual(t.generate([1],8),expected);
 const mutable=args.checkpoint.slice(),mod=binary.slice(),pending=createSession({...args,checkpoint:mutable,moduleBytes:mod});mutable.fill(0);mod.fill(0);assert.deepEqual((await pending).generate([3,7],5),before);
 const bad=args.checkpoint.slice();bad[33]=1;await assert.rejects(createSession({...args,checkpoint:bad}),/checkpoint digest/);await assert.rejects(createSession({...args,checkpoint:bad,checkpointHash:await digest(bad)}),/block/);
 const badModule=binary.slice();badModule[0]^=1;await assert.rejects(createSession({...args,moduleBytes:badModule}),/module digest/);
 const empty=Uint8Array.of(0,97,115,109,1,0,0,0);await assert.rejects(createSession({...args,moduleBytes:empty,moduleHash:await digest(empty)}),/decoder ABI/);
 const imports=Uint8Array.of(0,97,115,109,1,0,0,0,1,4,1,96,0,0,2,7,1,1,109,1,102,0,0);await assert.rejects(createSession({...args,moduleBytes:imports,moduleHash:await digest(imports)}),/module imports/);
 await assert.rejects(createSession({...args,moduleHash:undefined}),/trusted digest/);await assert.rejects(createSession({...args,moduleBytes:new Uint8Array(65537)}),/binary size/);
 await assert.rejects(createSession({...args,checkpoint:args.checkpoint.slice(0,1)}),/binary size/);
 await assert.rejects(createSession({...args,checkpoint:new Uint8Array(new SharedArrayBuffer(args.checkpoint.length))}),/shared buffer/);
 assert.deepEqual(s.generate([3,7],5),before);assert.ok(Object.isFrozen(s));assert.equal(s.memory,undefined);
});
test('bounded generation rejects malformed prompts without altering replay',async()=>{
 const s=await createSession(await argsFor(random(903,1))),a=s.generate([0,15],4);
 for(const [p,n] of [[[],1],[[0],0],[[0],33],[[0],1.5],[[0],'1'],[[16],1],[[-1],1],[[NaN],1],[['1'],1],[Array(1),1],[new Array(32).fill(0),2],[new Uint8Array([0]),1]])assert.throws(()=>s.generate(p,n),/context budget|token/);
 const custom=[0,15];custom[Symbol.iterator]=()=>{throw Error('custom iterator')};assert.deepEqual(s.generate(custom,4),a);
 assert.equal(s.generate(new Array(32).fill(0),1).consumed,32);assert.equal(s.generate([0],32).consumed,32);
 assert.deepEqual(s.generate([0,15],4),a);a.tokens[0]=-1;a.logits[0][0]=Infinity;const again=s.generate([0,15],4);assert.notEqual(again.tokens[0],-1);assert.ok(Number.isFinite(again.logits[0][0]));
});
