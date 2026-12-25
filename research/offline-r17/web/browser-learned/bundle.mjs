import {createTextSession} from '../tokenizer/text-session.mjs';
const SHA=/^[a-f0-9]{64}$/;
const files=[['manifestBytes','learned/manifest.json',1,1024],['tokenizerBytes','tokenizer/tokenizer.wasm',8,65536],['vocabularyBytes','learned/vocabulary.bin',17,8464],['modelBytes','transformer-adaptive/model.wasm',8,65536],['checkpointBytes','learned/checkpoint.bin',1952,3488]];
// Read a bounded response body, not just a server-supplied Content-Length.
export async function readBounded(url,min,max,signal){
 const response=await fetch(url,{redirect:'error',cache:'no-store',signal});
 if(!response.ok||!response.body)throw Error('artifact HTTP '+response.status);
 const reader=response.body.getReader(),parts=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max)throw Error('artifact size');parts.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(n<min)throw Error('artifact size');const b=new Uint8Array(n);let p=0;for(const part of parts){b.set(part,p);p+=part.length;}return b;
}
export async function openBundle(manifestHash,signal){
 if(typeof manifestHash!=='string'||!SHA.test(manifestHash))throw Error('trusted manifest digest');
 const args={manifestHash};
 for(const [key,path,min,max] of files)args[key]=await readBounded(new URL('../'+path,import.meta.url),min,max,signal);
 return createTextSession(args);
}
