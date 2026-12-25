import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {encode,load,digest,quantize} from './weights.mjs';
import {createSession} from './session.mjs';
import {reference} from './reference.mjs';
import {manifest,createTextSession} from './text-session.mjs';
import {vocabulary} from '../tokenizer/tokenizer.mjs';
const dir=new URL('./',import.meta.url),read=async p=>new Uint8Array(await readFile(new URL(p,dir))),write=(p,b)=>writeFile(new URL(p,dir),b);
const raw=await read('weights.f32'),training=JSON.parse(await readFile(new URL('training.json',dir),'utf8'));assert.equal(raw.length,24576);assert.equal(await digest(raw),training.weights_sha256);
const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),w=Array.from({length:6144},(_,i)=>v.getFloat32(i*4,true));
const policy=1,q=quantize(w,policy),checkpoint=encode(w,policy),checkpointHash=await digest(checkpoint),moduleBytes=await read('model.wasm'),moduleHash=await digest(moduleBytes),args={moduleBytes,moduleHash,checkpoint,checkpointHash};
const m=(await WebAssembly.instantiate(moduleBytes)).instance.exports;assert.deepEqual(await load(m,checkpoint,checkpointHash),q.decoded);assert.equal(m.packed_bytes(),checkpoint.length-1568);assert.throws(()=>m.memory.grow(1));
const session=await createSession(args),groups={train:[],validation:[],test:[]};
for(let a=0;a<32;a++)for(let b=a+1;b<32;b++)for(let c=b+1;c<32;c++){
 const k=(a*31+b*17+c*13)%10;groups[k===0?'validation':k===1?'test':'train'].push([a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]);
}
const argmax=x=>x.indexOf(Math.max(...x)),quality={};
for(const [name,ps] of Object.entries(groups)){
 assert.equal(ps.length,training[name].triples);let max=0,delta=0,correct=0,oracle=0,fp=0,positions=0,exact=0,minMargin=Infinity;
 const sample=Array.from({length:128},(_,i)=>ps[Math.floor(i*ps.length/128)]);
 for(const p of sample){
  const a=session.generate(p,62),expected=Array.from({length:62},(_,i)=>p[i%3]);assert.equal(a.consumed,64);
  const consumed=[...p,...a.tokens.slice(0,-1)],r=reference(q.decoded,consumed),f=reference(w,consumed);
  for(let i=0;i<62;i++){
   const x=a.logits[i],j=i+2,best=a.tokens[i];max=Math.max(max,...x.map((u,k)=>Math.abs(u-r[j][k])));delta=Math.max(delta,...x.map((u,k)=>Math.abs(u-f[j][k])));correct+=best===expected[i];oracle+=best===argmax(r[j]);fp+=best===argmax(f[j]);positions++;minMargin=Math.min(minMargin,x[best]-Math.max(...x.filter((_,k)=>k!==best)));
  }
  exact+=a.tokens.every((t,i)=>t===expected[i]);assert.deepEqual(session.generate(p,62),a);
 }
 assert.equal(correct,positions);assert.equal(oracle,positions);assert.equal(fp,positions);assert.equal(exact,sample.length);assert.ok(max<.0002);assert.ok(delta<.12);
 quality[name]={totalTriples:ps.length,sampled:sample.length,positions,comparisons:positions*32,correct,oracle,fp,exact,max,delta,minMargin};console.log(JSON.stringify({name,...quality[name]}));
}
const symbols=Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'),vocabularyBytes=vocabulary(symbols),vocabularyHash=await digest(vocabularyBytes),tokenizerBytes=await read('../tokenizer/tokenizer.wasm'),tokenizerHash=await digest(tokenizerBytes),manifestBytes=manifest({tokenizerHash,vocabularyHash,modelHash:moduleHash,checkpointHash}),manifestHash=await digest(manifestBytes),textArgs={manifestBytes,manifestHash,tokenizerBytes,vocabularyBytes,modelBytes:moduleBytes,checkpointBytes:checkpoint},text=await createTextSession(textArgs);
let textTokens=0;const textSample=Array.from({length:128},(_,i)=>groups.test[Math.floor(i*groups.test.length/128)]);
for(const p of textSample){const prompt=p.map(i=>symbols[i]).join(''),result=text.generate(prompt,62);assert.equal(result.text,prompt.repeat(21).slice(0,62));const direct=session.generate(p,62);assert.deepEqual(result.logits,direct.logits);assert.deepEqual(result.tokens,direct.tokens);textTokens+=result.tokens.length;}
// Same last two symbols, distinct first symbol: previous-two-only predictor cannot pass both.
let counterfactuals=0;for(let b=0;b<32;b++){const c=(b+1)%32,a=(b+2)%32,d=(b+3)%32;assert.equal(session.generate([a,b,c],1).tokens[0],a);assert.equal(session.generate([d,b,c],1).tokens[0],d);counterfactuals++;}
const bad=checkpoint.slice();bad[33]=1;await assert.rejects(createSession({...args,checkpoint:bad}),/checkpoint digest/);await assert.rejects(createSession({...args,checkpoint:bad,checkpointHash:await digest(bad)}),/block/);
await assert.rejects(createTextSession({...textArgs,vocabularyBytes:vocabulary(symbols.slice().reverse())}),/digest/);await assert.rejects(createSession({...args,moduleBytes:await read('../transformer-adaptive/model.wasm'),moduleHash:await digest(await read('../transformer-adaptive/model.wasm'))}),/ABI/);
assert.throws(()=>session.generate([0,1,2],63),/budget/);assert.throws(()=>text.generate('A?B',1),/unknown/);assert.throws(()=>session.generate([32],1),/token/);
const old=session.generate([0,1,2],3),mutable=checkpoint.slice(),pending=createSession({...args,checkpoint:mutable});mutable.fill(0);assert.deepEqual((await pending).generate([0,1,2],3),old);
const report={status:'PASS',policy,weightsHash:training.weights_sha256,moduleHash,checkpointHash,checkpointBytes:checkpoint.length,blocks8:q.blocks.filter(b=>b.width===1).length,blocks16:q.blocks.filter(b=>b.width===2).length,quality,text:{trajectories:textSample.length,tokens:textTokens,manifestHash,vocabularyHash,tokenizerHash,linearMemoryBytes:393216},counterfactuals};
await write('checkpoint.bin',checkpoint);await write('vocabulary.bin',vocabularyBytes);await write('manifest.json',manifestBytes);await write('qualification.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
