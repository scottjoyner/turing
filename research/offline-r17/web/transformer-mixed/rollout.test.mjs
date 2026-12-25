import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {encode,load,digest} from './weights.mjs';
import {reference} from '../transformer-int8/reference.mjs';
import {createSession} from './session.mjs';
const binary=new Uint8Array(await readFile(new URL('./model.wasm',import.meta.url))),moduleHash=await digest(binary);
const random=(seed,scale)=>{let x=seed;return Array.from({length:1536},()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return Math.fround(((x>>>0)/4294967296*2-1)*scale)})};
const argmax=v=>v.indexOf(Math.max(...v));
const setup=async w=>{const checkpoint=encode(w),checkpointHash=await digest(checkpoint);return {moduleBytes:binary,moduleHash,checkpoint,checkpointHash}};
async function evaluate(w,prompt,count,stress=false){
 const args=await setup(w),s=await createSession(args),a=s.generate(prompt,count);
 const raw=(await WebAssembly.instantiate(binary)).instance.exports,q=await load(raw,args.checkpoint,args.checkpointHash);
 const prefix=prompt.slice(),fpPrefix=prompt.slice();let error=0,deviation=0,samePrefix=0,freeAgreement=0,firstDivergence=null,ties=0;
 for(let i=0;i<count;i++){
  const expected=reference(q,prefix),fp=reference(w,prefix),free=argmax(reference(w,fpPrefix));
  if(a.tokens[i]!==argmax(expected)){assert.ok(stress); const stepError=Math.max(...a.logits[i].map((v,j)=>Math.abs(v-expected[j])));assert.ok(Math.max(...expected)-expected[a.tokens[i]]<=2*stepError);ties++;}samePrefix+=a.tokens[i]===argmax(fp);freeAgreement+=a.tokens[i]===free;
  if(firstDivergence===null&&a.tokens[i]!==free)firstDivergence=i;
  for(let j=0;j<16;j++){error=Math.max(error,Math.abs(a.logits[i][j]-expected[j]));deviation=Math.max(deviation,Math.abs(a.logits[i][j]-fp[j]));}
  prefix.push(a.tokens[i]);fpPrefix.push(free);
 }
 assert.deepEqual(s.generate(prompt,count),a);assert.equal(a.consumed,prompt.length+count-1);
 assert.ok(error<.0002,'implementation error '+error);
 return {count,error,deviation,samePrefix,freeAgreement,firstDivergence,ties};
}
test('independent free-running holdout, shared-prefix error and deterministic replay',async()=>{
 let comparisons=0,max=0,delta=0,same=0,free=0,exact=0;
 for(let seed=301;seed<=324;seed++){
  const prompt=Array.from({length:1+seed%4},(_,i)=>(seed+7*i)%16),r=await evaluate(random(seed,.25),prompt,33-prompt.length);
  comparisons+=r.count*16;max=Math.max(max,r.error);delta=Math.max(delta,r.deviation);same+=r.samePrefix;free+=r.freeAgreement;exact+=r.firstDivergence===null;
 }
 console.log(JSON.stringify({suite:'rollout',comparisons,max,delta,same,free,positions:comparisons/16,exactSequences:exact,sequences:24}));assert.ok(delta<.12);
});
test('admitted extreme weights: finite logits, bounded context and numerical oracle',async()=>{
 let comparisons=0,max=0,delta=0,same=0,free=0,ties=0;
 const cases=[new Array(1536).fill(0),new Array(1536).fill(2),Array.from({length:1536},(_,i)=>i%2?2:-2),random(401,.5),random(402,1),random(403,2),random(404,2),random(405,1e-38)];
 for(const w of cases){const r=await evaluate(w,[3],32,true);ties+=r.ties;comparisons+=r.count*16;max=Math.max(max,r.error);delta=Math.max(delta,r.deviation);same+=r.samePrefix;free+=r.freeAgreement;}
 console.log(JSON.stringify({suite:'stress',comparisons,max,delta,same,free,ties,positions:comparisons/16,quality:delta<.12?'PASS':'FAIL'}));
 if(process.env.TURING_REQUIRE_STRESS_PARITY==='1')assert.ok(delta<.12,'stress FP32 deviation '+delta);
});
test('session admission rejects invalid tokens, counts, budgets and binary mutations',async()=>{
 const args=await setup(random(501,.25)),s=await createSession(args),before=s.generate([0,15],3);
 for(const [p,n] of [[[],1],[[0],0],[[0],33],[[0],1.5],[[0],'1'],[[16],1],[[-1],1],[[NaN],1],[['1'],1],[Array(1),1],[new Array(32).fill(0),2]])assert.throws(()=>s.generate(p,n),/context budget|token/);
 assert.equal(s.generate(new Array(32).fill(0),1).consumed,32);
 const custom=[0,15];custom[Symbol.iterator]=()=>{throw Error('untrusted iterator')};assert.deepEqual(s.generate(custom,3),before);
 await assert.rejects(createSession({...args,moduleBytes:new Uint8Array(65537)}),/binary size/);
 await assert.rejects(createSession({...args,checkpoint:args.checkpoint.slice(1)}),/binary size/);
 const bad=args.checkpoint.slice();bad[32]^=1;await assert.rejects(createSession({...args,checkpoint:bad}),/digest/);
 const badModule=binary.slice();badModule[0]^=1;await assert.rejects(createSession({...args,moduleBytes:badModule}),/module digest/);
 await assert.rejects(createSession({...args,moduleHash:undefined}),/trusted digest/);
 const mutable=args.checkpoint.slice(),p=createSession({...args,checkpoint:mutable});mutable.fill(0);assert.deepEqual((await p).generate([0,15],3),before);
 before.tokens[0]=-1;assert.notEqual(s.generate([0,15],3).tokens[0],-1);assert.ok(Object.isFrozen(s));
});
