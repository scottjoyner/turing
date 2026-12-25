// R21: bounded independent sessions over the trusted adaptive WASM decoder.
import {digest,load} from './weights.mjs';
const CONTEXT=32,VOCAB=16,MAX_MODULE=65536,MIN_CHECKPOINT=1952,MAX_CHECKPOINT=3488;
const SHA=/^[a-f0-9]{64}$/;
const FUNCTIONS=['count','blocks','packed_bytes','position','begin','block','put','commit','reset','step','logit'];
function snapshot(bytes,min,max){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<min||bytes.byteLength>max)throw Error('binary size');
 if(!(bytes.buffer instanceof ArrayBuffer))throw Error('shared buffer');
 return new Uint8Array(bytes);
}
export async function createSession({moduleBytes,moduleHash,checkpoint,checkpointHash}){
 if(typeof moduleHash!=='string'||!SHA.test(moduleHash)||typeof checkpointHash!=='string'||!SHA.test(checkpointHash))throw Error('trusted digest required');
 const binary=snapshot(moduleBytes,8,MAX_MODULE),weights=snapshot(checkpoint,MIN_CHECKPOINT,MAX_CHECKPOINT);
 if(await digest(binary)!==moduleHash)throw Error('module digest');
 if(await digest(weights)!==checkpointHash)throw Error('checkpoint digest');
 const module=await WebAssembly.compile(binary);
 if(WebAssembly.Module.imports(module).length)throw Error('module imports');
 const m=(await WebAssembly.instantiate(module)).exports;
 if(FUNCTIONS.some(n=>typeof m[n]!=='function')||!(m.memory instanceof WebAssembly.Memory)||!(m.memory.buffer instanceof ArrayBuffer)||m.memory.buffer.byteLength!==131072||m.count()!==1536||m.blocks()!==48)throw Error('decoder ABI');
 await load(m,weights,checkpointHash);
 const packedBytes=m.packed_bytes();
 if(packedBytes!==weights.length-416||m.position()!==0)throw Error('decoder admission');
 function generate(prompt,count){
  if(!Array.isArray(prompt))throw Error('context budget');
  const n=prompt.length;
  if(n<1||n>CONTEXT||!Number.isInteger(count)||count<1||count>CONTEXT||n+count-1>CONTEXT)throw Error('context budget');
  const input=Array.from({length:n},(_,i)=>prompt[i]);
  if(!input.every(t=>Number.isInteger(t)&&t>=0&&t<VOCAB))throw Error('token');
  const tokens=[],logits=[];
  function step(t){
   const best=m.step(t),values=Array.from({length:VOCAB},(_,i)=>m.logit(i));
   if(!values.every(Number.isFinite)||best!==values.indexOf(Math.max(...values)))throw Error('decoder output');
   return {best,values};
  }
  m.reset();
  try{
   let result;for(const t of input)result=step(t);
   for(let i=0;i<count;i++){
    tokens.push(result.best);logits.push(result.values);
    if(i+1<count)result=step(result.best);
   }
   const consumed=n+count-1;
   if(m.position()!==consumed||m.memory.buffer.byteLength!==131072)throw Error('decoder state');
   return {tokens,logits,consumed};
  }finally{m.reset()}
 }
 return Object.freeze({generate,moduleHash,checkpointHash,packedBytes,checkpointBytes:weights.length});
}
