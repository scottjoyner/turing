import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {digest,vocabulary} from '../tokenizer/tokenizer.mjs';
import {manifest,createTextSession} from '../tokenizer/text-session.mjs';
const dir=new URL('./',import.meta.url),read=async p=>new Uint8Array(await readFile(new URL(p,dir)));
const report=JSON.parse(await readFile(new URL('qualification.json',dir),'utf8'));
const tokenizerBytes=await read('../tokenizer/tokenizer.wasm'),modelBytes=await read('../transformer-adaptive/model.wasm'),checkpointBytes=await read('checkpoint.bin');
assert.equal(await digest(modelBytes),report.moduleHash);assert.equal(await digest(checkpointBytes),report.checkpointHash);
const symbols=Array.from('ABCDEFGHIJKLMNOP'),vocabularyBytes=vocabulary(symbols),vocabularyHash=await digest(vocabularyBytes),tokenizerHash=await digest(tokenizerBytes);
const manifestBytes=manifest({tokenizerHash,vocabularyHash,modelHash:report.moduleHash,checkpointHash:report.checkpointHash}),manifestHash=await digest(manifestBytes);
const args={tokenizerBytes,vocabularyBytes,modelBytes,checkpointBytes,manifestBytes,manifestHash},s=await createTextSession(args);
let trajectories=0,correct=0;for(let a=0;a<16;a++)for(let b=0;b<16;b++)if([5,11].includes((b-a+16)%16)){
 const prompt=symbols[a]+symbols[b],out=s.generate(prompt,31),expected=(prompt.repeat(16)).slice(0,31);
 assert.deepEqual(out.input,[a,b]);assert.equal(out.text,expected);assert.equal(out.consumed,32);assert.deepEqual(s.generate(prompt,31),out);correct+=out.tokens.length;trajectories++;
}
await assert.rejects(createTextSession({...args,vocabularyBytes:vocabulary(symbols.slice().reverse())}),/digest/);
const bad=manifestBytes.slice();bad[0]^=1;await assert.rejects(createTextSession({...args,manifestBytes:bad}),/manifest digest/);
assert.throws(()=>s.generate('AZ',1),/unknown/);assert.throws(()=>s.generate('AF',32),/context budget/);
const result={status:'PASS',trajectories,correct,tokenizerHash,vocabularyHash,manifestHash,modelHash:report.moduleHash,checkpointHash:report.checkpointHash,linearMemoryBytes:393216,examples:['AF','BA','KP'].filter(p=>[5,11].includes((symbols.indexOf(p[1])-symbols.indexOf(p[0])+16)%16)).map(prompt=>({prompt,continuation:s.generate(prompt,12).text}))};
for(const [file,bytes] of [['vocabulary.bin',vocabularyBytes],['manifest.json',manifestBytes],['text-qualification.json',new TextEncoder().encode(JSON.stringify(result,null,2)+'\n')]])await writeFile(new URL(file,dir),bytes);
console.log(JSON.stringify(result,null,2));
