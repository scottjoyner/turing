// Bounded, host-side session over the trusted R18 WASM binary. No raw WASM exports escape.
import {load,digest,size} from './weights.mjs';
const CONTEXT=32,VOCAB=16,MAX_MODULE=65536;
function snapshot(bytes,max,exact=false){
 if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>max||(exact&&bytes.length!==max))throw Error('binary size');
 const copy=new Uint8Array(bytes.length);copy.set(bytes);return copy;
}
export async function createSession({moduleBytes,moduleHash,checkpoint,checkpointHash}){
 if(typeof moduleHash!=='string'||!/^[a-f0-9]{64}$/.test(moduleHash)||typeof checkpointHash!=='string'||!/^[a-f0-9]{64}$/.test(checkpointHash))throw Error('trusted digest required');
 const binary=snapshot(moduleBytes,MAX_MODULE),weights=snapshot(checkpoint,size,true);
 if(await digest(binary)!==moduleHash)throw Error('module digest');
 const module=await WebAssembly.compile(binary);
 if(WebAssembly.Module.imports(module).length!==0)throw Error('unexpected imports');
 const m=(await WebAssembly.instantiate(module)).exports;
 if(!(m.memory instanceof WebAssembly.Memory)||m.memory.buffer.byteLength!==131072)throw Error('memory contract');
 await load(m,weights,checkpointHash);
 function generate(prompt,count){
  if(!Array.isArray(prompt))throw Error('context budget');
  const n=prompt.length;
  if(n<1||n>CONTEXT||!Number.isInteger(count)||count<1||count>CONTEXT||n+count-1>CONTEXT)throw Error('context budget');
  const tokens=Array.from({length:n},(_,i)=>prompt[i]);
  if(!tokens.every(t=>Number.isInteger(t)&&t>=0&&t<VOCAB))throw Error('token');
  const output=[],logits=[];
  function step(t){const best=m.step(t);if(!Number.isInteger(best)||best<0||best>=VOCAB)throw Error('decoder rejected token');return best;}
  m.reset();
  try{
   let best;for(const t of tokens)best=step(t);
   for(let i=0;i<count;i++){
    const values=Array.from({length:VOCAB},(_,j)=>m.logit(j));
    if(!values.every(Number.isFinite))throw Error('nonfinite logits');
    output.push(best);logits.push(values);
    if(i+1<count)best=step(best);
   }
   return {tokens:output,logits,consumed:tokens.length+count-1};
  }finally{m.reset()}
 }
 return Object.freeze({generate,moduleHash,checkpointHash});
}
