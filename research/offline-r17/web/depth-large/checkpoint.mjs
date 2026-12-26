import {digest} from '../depth-ingest/format.mjs';
const MAGIC='TURLCP01',HEADER=84,STRIDE=2052,MAX=128,enc=new TextEncoder();
export function encodeCheckpoint(state,raw){
 const b=new Uint8Array(HEADER+raw.length),v=new DataView(b.buffer);b.set(enc.encode(MAGIC));v.setUint32(8,state.seq,true);v.setUint32(12,state.chunks,true);v.setFloat32(16,state.cell??0,true);state.accepted.forEach((n,i)=>v.setUint32(20+4*i,n,true));b.set(raw,HEADER);return b;
}
// Authenticated state commitment must come from the exact verified journal head.
export async function decodeCheckpoint(input,{moduleHash,maxChunks,frames,expectedStateHash}){
 if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<HEADER||input.length>HEADER+MAX*STRIDE)throw Error('checkpoint bytes');
 const b=new Uint8Array(input),v=new DataView(b.buffer),seq=v.getUint32(8,true),chunks=v.getUint32(12,true),cell=v.getFloat32(16,true);
 if(new TextDecoder().decode(b.subarray(0,8))!==MAGIC||seq!==frames.length||seq>16||chunks>maxChunks||b.length!==HEADER+chunks*STRIDE||(seq?cell!==frames[0].cell:Object.is(cell,0)===false))throw Error('checkpoint header');
 const accepted=[];for(let i=0;i<16;i++){const n=v.getUint32(20+i*4,true);if(i<seq){if(frames[i].cell!==cell||n>frames[i].positive)throw Error('checkpoint accepted');accepted.push(n);}else if(n)throw Error('checkpoint padding');}
 let prior=-1,occupied=0,observations=0;
 for(let i=0;i<chunks;i++){const off=HEADER+i*STRIDE,id=v.getUint32(off,true);if(id<=prior||id>=32768)throw Error('checkpoint chunk order');prior=id;let count=0;for(let k=0;k<512;k++){const n=v.getUint32(off+4+k*4,true);if(n>65536)throw Error('checkpoint counter');if(n){count++;observations+=n;}}if(!count)throw Error('checkpoint empty chunk');occupied+=count;}
 if(observations!==accepted.reduce((a,b)=>a+b,0))throw Error('checkpoint conservation');
 const stateHash=await digest(enc.encode(JSON.stringify(['turing/large-chunk-world/v1',moduleHash,maxChunks,seq?cell:null,accepted,await digest(b.subarray(HEADER))])));
 if(stateHash!==expectedStateHash)throw Error('checkpoint state commitment');
 return {seq,stateHash,cell:seq?cell:null,accepted,chunks,occupied,observations,chunkPayloadBytes:chunks*2048};
}
