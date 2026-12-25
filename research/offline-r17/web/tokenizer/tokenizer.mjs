import {digest} from '../transformer-int8/weights.mjs';
export {digest};
const SHA=/^[a-f0-9]{64}$/,LIMIT=4096,MAX_VOCAB=16+256*33,utf=new TextEncoder(),text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
export function snapshot(b,min,max){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<min||b.length>max)throw Error('binary size or buffer');return new Uint8Array(b);}
function utf8(s,max){if(typeof s!=='string'||s.length>max||!s.isWellFormed())throw Error('text budget or Unicode');const b=utf.encode(s);if(b.length>max)throw Error('text budget');return b;}
export function vocabulary(tokens){
 if(!Array.isArray(tokens)||tokens.length<1||tokens.length>256)throw Error('vocabulary count');
 const pieces=Array.from({length:tokens.length},(_,i)=>utf8(tokens[i],32));if(pieces.some(x=>!x.length)||new Set(pieces.map(x=>Array.from(x).join(','))).size!==pieces.length)throw Error('empty or duplicate token');
 const b=new Uint8Array(16+pieces.reduce((s,x)=>s+1+x.length,0)),v=new DataView(b.buffer);b.set(utf.encode('TURVOC01'));[1,pieces.length,32,0].forEach((x,i)=>v.setUint16(8+i*2,x,true));let p=16;
 for(const x of pieces){b[p++]=x.length;b.set(x,p);p+=x.length;}return b;
}
export async function createTokenizer({moduleBytes,moduleHash,vocabularyBytes,vocabularyHash}){
 if(typeof moduleHash!=='string'||!SHA.test(moduleHash)||typeof vocabularyHash!=='string'||!SHA.test(vocabularyHash))throw Error('trusted digest required');
 const binary=snapshot(moduleBytes,8,65536),voc=snapshot(vocabularyBytes,17,MAX_VOCAB);
 if(await digest(binary)!==moduleHash||await digest(voc)!==vocabularyHash)throw Error('digest');
 const module=await WebAssembly.compile(binary);if(WebAssembly.Module.imports(module).length)throw Error('module imports');const m=(await WebAssembly.instantiate(module)).exports;
 if(['input_ptr','ids_ptr','text_ptr','admit','count','encode','decode','result_kind','result_count'].some(k=>typeof m[k]!=='function')||!(m.memory instanceof WebAssembly.Memory)||m.memory.buffer.byteLength!==262144||!(m.memory.buffer instanceof ArrayBuffer))throw Error('tokenizer ABI');
 const write=b=>new Uint8Array(m.memory.buffer,m.input_ptr(),b.length).set(b);write(voc);const count=m.admit(voc.length);if(count<1||count>256||m.count()!==count)throw Error('vocabulary format');
 function encode(s){const b=utf8(s,LIMIT);write(b);const n=m.encode(b.length);if(n===-2)throw Error('unknown token');if(n<0||n>LIMIT||m.result_kind()!==1||m.result_count()!==n)throw Error('encode');const view=new DataView(m.memory.buffer,m.ids_ptr(),n*2);return Array.from({length:n},(_,i)=>view.getUint16(i*2,true));}
 function decode(tokens){if(!Array.isArray(tokens)||tokens.length>LIMIT)throw Error('token budget');const n=tokens.length,b=new Uint8Array(n*2),v=new DataView(b.buffer);for(let i=0;i<n;i++){const id=tokens[i];if(!Number.isInteger(id)||id<0||id>=count)throw Error('token id');v.setUint16(i*2,id,true);}write(b);const k=m.decode(n);if(k<0||k>LIMIT||m.result_kind()!==2||m.result_count()!==k)throw Error('decode budget');return text.decode(new Uint8Array(m.memory.buffer,m.text_ptr(),k));}
 return Object.freeze({encode,decode,count,moduleHash,vocabularyHash});
}
