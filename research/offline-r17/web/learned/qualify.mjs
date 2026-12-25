import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {encode,digest,quantize} from '../transformer-adaptive/weights.mjs';
import {createSession} from '../transformer-adaptive/session.mjs';
import {reference} from '../transformer-int8/reference.mjs';
const dir=new URL('./',import.meta.url),raw=new Uint8Array(await readFile(new URL('weights.f32',dir)));
const receipt=JSON.parse(await readFile(new URL('training.json',dir),'utf8'));
assert.equal(raw.length,6144);assert.equal(await digest(raw),receipt.weights_sha256);
const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),w=Array.from({length:1536},(_,i)=>view.getFloat32(i*4,true));
const policy=1,q=quantize(w,policy),checkpoint=encode(w,policy),checkpointHash=await digest(checkpoint);
const moduleBytes=new Uint8Array(await readFile(new URL('../transformer-adaptive/model.wasm',dir))),moduleHash=await digest(moduleBytes);
const s=await createSession({moduleBytes,moduleHash,checkpoint,checkpointHash});
const pairs=Array.from({length:16},(_,a)=>Array.from({length:16},(_,b)=>[a,b])).flat().filter(([a,b])=>a!==b);
const distance=([a,b])=>Math.min((b-a+16)%16,(a-b+16)%16);
const split={train:pairs.filter(p=>![3,5].includes(distance(p))),validation:pairs.filter(p=>distance(p)===3),test:pairs.filter(p=>distance(p)===5)};
const argmax=v=>v.indexOf(Math.max(...v));
const quality={};
for(const [name,ps] of Object.entries(split)){
 let count=0,comparisons=0,correct=0,oracle=0,fpCorrect=0,fpAgree=0,exact=0,maxError=0,delta=0,minMargin=Infinity;
 for(const [a,b] of ps){
  const result=s.generate([a,b],31),prefix=[a,b];assert.equal(result.consumed,32);
  const expected=Array.from({length:31},(_,i)=>i%2?b:a);
  for(let i=0;i<31;i++){
   const v=result.logits[i],r=reference(q.decoded,prefix),f=reference(w,prefix),best=result.tokens[i];
   const error=Math.max(...v.map((x,j)=>Math.abs(x-r[j]))),diff=Math.max(...v.map((x,j)=>Math.abs(x-f[j])));
   maxError=Math.max(maxError,error);delta=Math.max(delta,diff);minMargin=Math.min(minMargin,v[best]-Math.max(...v.filter((_,j)=>j!==best)));
   correct+=best===expected[i];oracle+=best===argmax(r);fpAgree+=best===argmax(f);fpCorrect+=argmax(f)===expected[i];count++;comparisons+=16;prefix.push(best);
  }
  exact+=result.tokens.every((t,i)=>t===expected[i]);assert.deepEqual(s.generate([a,b],31),result);
 }
 quality[name]={pairs:ps.length,positions:count,comparisons,correct,oracle,fpCorrect,fpAgree,exact,maxError,delta,minMargin};
 assert.equal(correct,count);assert.equal(oracle,count);assert.equal(fpAgree,count);assert.equal(exact,ps.length);assert.ok(maxError<.0002);assert.ok(delta<.12);
}
// Same current token, different previous tokens in unseen pair families: prediction must differ.
let contextPairs=0;
for(let b=0;b<16;b++){const a=(b+5)%16,c=(b+11)%16;assert.equal(s.generate([a,b],1).tokens[0],a);assert.equal(s.generate([c,b],1).tokens[0],c);contextPairs++;}
const bad=checkpoint.slice();bad[32]^=1;await assert.rejects(createSession({moduleBytes,moduleHash,checkpoint:bad,checkpointHash}),/checkpoint digest/);
assert.throws(()=>s.generate([0,5],32),/context budget/);
const report={status:'PASS',schema:'turing/learned-repeat/v1',policy,moduleHash,weightsHash:receipt.weights_sha256,checkpointHash,checkpointBytes:checkpoint.length,blocks8:q.blocks.filter(b=>b.width===1).length,blocks16:q.blocks.filter(b=>b.width===2).length,quality,contextPairs,decoderLinearMemoryBytes:131072,example:{prompt:[0,5],generated:s.generate([0,5],12).tokens}};
await writeFile(new URL('checkpoint.bin',dir),checkpoint);await writeFile(new URL('qualification.json',dir),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
