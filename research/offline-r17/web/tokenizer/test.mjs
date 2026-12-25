import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createTokenizer,vocabulary,digest} from './tokenizer.mjs';
import {createTextSession,manifest} from './text-session.mjs';
import {createSession} from '../transformer-adaptive/session.mjs';
import {encode} from '../transformer-adaptive/weights.mjs';
import {random} from '../transformer-adaptive/fixtures.mjs';
const bin=new Uint8Array(await readFile(new URL('./tokenizer.wasm',import.meta.url))),moduleHash=await digest(bin);
const pieces=['a','b','c','ab','bc',' ','hello','world','!','\n','é','猫','🙂','he','ll','o'];
const args=async p=>{const vocabularyBytes=vocabulary(p);return {moduleBytes:bin,moduleHash,vocabularyBytes,vocabularyHash:await digest(vocabularyBytes)};};
const tok=async p=>createTokenizer(await args(p));
function oracle(s,p){const out=[];while(s.length){let id=-1;for(let i=0;i<p.length;i++)if(s.startsWith(p[i])&&(id<0||p[i].length>p[id].length))id=i;if(id<0)throw Error('unknown');out.push(id);s=s.slice(p[id].length);}return out;}
test('UTF-8 longest match against independent string oracle',async()=>{
 const t=await tok(pieces);assert.deepEqual(t.encode('hello world!é猫🙂'),[6,5,7,8,10,11,12]);assert.deepEqual(t.encode('abc'),[3,2]);assert.deepEqual(t.encode(''),[]);assert.equal(t.decode([]),'');
 let seed=42,pass=0,rejected=0;for(let i=0;i<1024;i++){let s='';for(let j=0;j<1+i%31;j++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;s+=pieces[(seed>>>0)%pieces.length];}let expected;try{expected=oracle(s,pieces)}catch{assert.throws(()=>t.encode(s),/unknown/);rejected++;continue;}const actual=t.encode(s);assert.deepEqual(actual,expected);assert.equal(t.decode(actual),s);pass++;}
 assert.equal(pass+rejected,1024);const ambiguous=await tok(['a','ab','bc']);assert.throws(()=>ambiguous.encode('abc'),/unknown/);assert.throws(()=>t.encode('x'),/unknown/);assert.throws(()=>t.encode('é'.normalize('NFD')),/unknown/);assert.throws(()=>t.encode('\ud800'),/Unicode/);console.log(JSON.stringify({suite:'oracle',pass,rejected,fixtures:1024}));
});
test('maximum vocabulary, input/output budgets, malformed IDs and Unicode',async()=>{
 const all=Array.from({length:256},(_,i)=>String.fromCodePoint(0x400+i)),t=await tok(all);assert.equal(t.count,256);assert.deepEqual(t.encode(all.join('')),Array.from({length:256},(_,i)=>i));assert.equal(t.decode([255]),all[255]);
 const b=await tok(['a','a'.repeat(32),'\ufeff','\0','🙂']);assert.equal(b.encode('a'.repeat(4096)).length,128);assert.equal(b.decode(new Array(128).fill(1)).length,4096);assert.throws(()=>b.decode(new Array(129).fill(1)),/budget/);assert.throws(()=>b.encode('a'.repeat(4097)),/budget/);assert.throws(()=>b.encode('🙂'.repeat(1025)),/budget/);assert.equal(b.decode(b.encode('\ufeff\0🙂')),'\ufeff\0🙂');
 for(const bad of [[-1],[5],[NaN],['0'],Array(1),new Uint8Array([0]),new Array(4097).fill(0)])assert.throws(()=>b.decode(bad),/budget|id/);
 for(const p of [[],[''],['a','a'],['a'.repeat(33)],['\udfff'],new Array(257).fill('a')])assert.throws(()=>vocabulary(p));
 const worst=await tok(Array.from({length:256},(_,i)=>String.fromCodePoint(0x100+i)+'z'.repeat(30)));assert.equal(worst.count,256);assert.equal(worst.decode([255]),String.fromCodePoint(0x1ff)+'z'.repeat(30));
});
test('raw WASM transactional vocabulary and strict UTF-8 validation',async()=>{
 const m=(await WebAssembly.instantiate(bin)).instance.exports,good=vocabulary(pieces),write=b=>new Uint8Array(m.memory.buffer,m.input_ptr(),b.length).set(b);write(good);assert.equal(m.admit(good.length),16);
 const malformed=[good.slice(0,-1),new Uint8Array([...good,0]),good.slice(),good.slice(),good.slice(),good.slice()];malformed[2][14]=1;malformed[3][16]=0;malformed[4][17]=0xff;malformed[5][19]=97;
 for(const b of malformed){write(b);assert.equal(m.admit(b.length),-1);assert.equal(m.count(),16);assert.equal(m.result_count(),0);write(new TextEncoder().encode('ab'));assert.equal(m.encode(2),1);assert.equal(new DataView(m.memory.buffer,m.ids_ptr(),2).getUint16(0,true),3);}
 for(const b of [[0xc0,0xaf],[0xe0,0x80,0x80],[0xed,0xa0,0x80],[0xf4,0x90,0x80,0x80],[0xf0,0x9f],[0x80]]){write(Uint8Array.from(b));assert.equal(m.encode(b.length),-1);assert.equal(m.result_kind(),0);}
 write(Uint8Array.of(255,0));assert.equal(m.decode(1),-1);assert.equal(m.result_count(),0);assert.equal(m.encode(4097),-1);assert.equal(m.admit(16385),-1);assert.throws(()=>m.memory.grow(1));
 const a=await args(pieces),bad=good.slice();bad[14]=1;await assert.rejects(createTokenizer({...a,vocabularyBytes:bad}),/digest/);await assert.rejects(createTokenizer({...a,vocabularyBytes:bad,vocabularyHash:await digest(bad)}),/format/);
 const mutable=good.slice(),pending=createTokenizer({...a,vocabularyBytes:mutable});mutable.fill(0);assert.deepEqual((await pending).encode('ab'),[3]);await assert.rejects(createTokenizer({...a,vocabularyBytes:new Uint8Array(new SharedArrayBuffer(good.length))}),/buffer/);
});
test('manifest-bound text inference matches actual adaptive decoder',async()=>{
 const modelBytes=new Uint8Array(await readFile(new URL('../transformer-adaptive/model.wasm',import.meta.url))),modelHash=await digest(modelBytes),checkpointBytes=encode(random(1001,.25),1),checkpointHash=await digest(checkpointBytes),vocabularyBytes=vocabulary(pieces),vocabularyHash=await digest(vocabularyBytes);
 const manifestBytes=manifest({tokenizerHash:moduleHash,vocabularyHash,modelHash,checkpointHash}),manifestHash=await digest(manifestBytes),a={manifestBytes,manifestHash,tokenizerBytes:bin,vocabularyBytes,modelBytes,checkpointBytes};const t=await createTextSession(a),raw=await createSession({moduleBytes:modelBytes,moduleHash:modelHash,checkpoint:checkpointBytes,checkpointHash});
 const prompt='hello world!',input=[6,5,7,8],out=t.generate(prompt,29),expected=raw.generate(input,29);assert.deepEqual(out.input,input);assert.deepEqual(out.tokens,expected.tokens);assert.deepEqual(out.logits,expected.logits);assert.equal(out.text,t.decode(expected.tokens));assert.equal(out.consumed,32);assert.deepEqual(t.generate(prompt,29),out);
 await assert.rejects(createTextSession({...a,vocabularyBytes:vocabulary(pieces.slice().reverse())}),/digest/);const short=vocabulary(pieces.slice(1)),shortManifest=manifest({tokenizerHash:moduleHash,vocabularyHash:await digest(short),modelHash,checkpointHash});await assert.rejects(createTextSession({...a,vocabularyBytes:short,manifestBytes:shortManifest,manifestHash:await digest(shortManifest)}),/count/);
 const spaced=new Uint8Array([...manifestBytes,32]);await assert.rejects(createTextSession({...a,manifestBytes:spaced,manifestHash:await digest(spaced)}),/canonical/);const changed=checkpointBytes.slice();changed[32]^=1;await assert.rejects(createTextSession({...a,checkpointBytes:changed}),/digest/);assert.throws(()=>t.generate('unknown',1),/unknown/);assert.throws(()=>t.generate(prompt,30),/budget/);assert.deepEqual(t.generate(prompt,29),out);
 console.log(JSON.stringify({suite:'text-session',input,generated:out.tokens,comparisons:29*16,consumed:out.consumed,manifestHash}));
});
