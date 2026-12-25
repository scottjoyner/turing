import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createTextSession} from '../tokenizer/text-session.mjs';
import {digest} from '../tokenizer/tokenizer.mjs';
const read=async p=>new Uint8Array(await readFile(new URL('../'+p,import.meta.url)));
const manifestBytes=await read('learned/manifest.json'),manifestHash=await digest(manifestBytes);
const s=await createTextSession({manifestBytes,manifestHash,tokenizerBytes:await read('tokenizer/tokenizer.wasm'),vocabularyBytes:await read('learned/vocabulary.bin'),modelBytes:await read('transformer-adaptive/model.wasm'),checkpointBytes:await read('learned/checkpoint.bin')});
const cases=[];for(let a=0;a<16;a++)for(let b=0;b<16;b++)if([5,11].includes((b-a+16)%16)){
 const prompt=String.fromCharCode(65+a,65+b),result=s.generate(prompt,31);assert.equal(result.text,prompt.repeat(16).slice(0,31));cases.push({prompt,result});
}
const bytes=new TextEncoder().encode(JSON.stringify({manifestHash,cases}));
await writeFile(new URL('./oracle.json',import.meta.url),bytes);console.log(JSON.stringify({manifestHash,cases:cases.length,oracleHash:await digest(bytes),bytes:bytes.length}));
