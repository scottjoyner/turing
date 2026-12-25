import {createTokenizer,digest,snapshot} from './tokenizer.mjs';
import {createSession} from '../transformer-adaptive/session.mjs';
const SHA=/^[a-f0-9]{64}$/,utf=new TextEncoder();
export function manifest({tokenizerHash,vocabularyHash,modelHash,checkpointHash}){
 const hashes=[tokenizerHash,vocabularyHash,modelHash,checkpointHash];if(!hashes.every(x=>typeof x==='string'&&SHA.test(x)))throw Error('manifest digest');return utf.encode(JSON.stringify(['turing/text-session/v1',...hashes,16,32]));
}
export async function createTextSession({manifestBytes,manifestHash,tokenizerBytes,vocabularyBytes,modelBytes,checkpointBytes}){
 if(typeof manifestHash!=='string'||!SHA.test(manifestHash))throw Error('trusted manifest digest');
 const b=snapshot(manifestBytes,1,1024),t=snapshot(tokenizerBytes,8,65536),v=snapshot(vocabularyBytes,17,8464),m=snapshot(modelBytes,8,65536),c=snapshot(checkpointBytes,1952,3488);
 if(await digest(b)!==manifestHash)throw Error('manifest digest');const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b),a=JSON.parse(raw);
 if(!Array.isArray(a)||a.length!==7||a[0]!=='turing/text-session/v1'||a[5]!==16||a[6]!==32)throw Error('manifest schema');
 const [,tokenizerHash,vocabularyHash,modelHash,checkpointHash]=a;if(raw!==new TextDecoder().decode(manifest({tokenizerHash,vocabularyHash,modelHash,checkpointHash})))throw Error('manifest canonical');
 const tok=await createTokenizer({moduleBytes:t,moduleHash:tokenizerHash,vocabularyBytes:v,vocabularyHash});if(tok.count!==16)throw Error('model vocabulary count');
 const model=await createSession({moduleBytes:m,moduleHash:modelHash,checkpoint:c,checkpointHash});
 function generate(prompt,count){const input=tok.encode(prompt),result=model.generate(input,count);return {...result,input,text:tok.decode(result.tokens)};}
 return Object.freeze({generate,encode:tok.encode,decode:tok.decode,manifestHash});
}
