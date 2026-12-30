// Run with Node: node wasm_parity.mjs module.wasm native.txt
// Independent canonical fixture oracle: node wasm_parity.mjs --oracle-only
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const N=3*4096+19, sizes=[1,7,127,128,257,1024,4095,4096];
function u32(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;}
function u64(n){const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;}
function digest(domain,...parts){
  const d=Buffer.from(domain);
  return createHash('sha256').update('TURCID01').update(u64(d.length)).update(d)
    .update(Buffer.concat(parts)).digest();
}
function pcm(frames){
  const b=Buffer.alloc(frames.length*8);
  frames.forEach((f,i)=>{b.writeFloatLE(f[0],i*8);b.writeFloatLE(f[1],i*8+4);});
  return b;
}
function audioId(frames){return digest('turing.audio.stereo.f32le.v1',u32(48000),u64(frames.length),pcm(frames));}
function oracle(){
  const source=Array.from({length:N},(_,i)=>[Math.fround(i/N),-0]);
  const a=Array.from({length:4105},()=>[0.75,-0.25]);
  const b=Array.from({length:17},()=>[3.4028234663852886e38,-0]);
  const ids=[source,a,b].map(audioId);
  const entries=[{start:4093,frames:a,fade:2048,id:ids[1]},{start:9000,frames:b,fade:0,id:ids[2]}];
  const plan=Buffer.concat([Buffer.from('TURDAW01'),u32(48000),u32(2),u64(N),ids[0],
    ...entries.flatMap(e=>[u64(e.start),u64(e.frames.length),u64(e.fade),e.id])]);
  assert.equal(plan.length,168);
  const rendered=source.map(f=>f.slice());
  for(const e of entries){
    for(let i=0;i<e.frames.length;i++){
      const w=e.fade===0?1:Math.min(1,Math.min(i,e.frames.length-1-i)/e.fade);
      rendered[e.start+i]=source[e.start+i].map((v,ch)=>Math.fround(v*(1-w)+e.frames[i][ch]*w));
    }
  }
  assert(Object.is(rendered[0][1],-0));
  assert.equal(rendered[9000][0],3.4028234663852886e38);
  const payload=pcm(rendered);
  return [...ids,...sizes.map(size=>digest('turing.studio.parity.v1',plan,u64(size),payload))]
    .map((d,i)=>i+' '+d.toString('hex'));
}
const independent=oracle();
const [wasm,native]=process.argv.slice(2);
if(wasm==='--oracle-only'){
  console.log(independent.join('\n'));
  process.exit(0);
}
assert(wasm&&native,'Provide a WASM module and native digest file, or --oracle-only');
const module=await WebAssembly.compile(readFileSync(wasm));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const {exports:e}=await WebAssembly.instantiate(module,{});
assert.equal(typeof e.parity_run,'function');
assert.equal(typeof e.parity_word,'function');
const expected=readFileSync(native,'utf8').trim().split(/\r?\n/);
assert.deepEqual(expected,independent);
function run(){
  assert.equal(e.parity_run(),11);
  const result=[];
  for(let i=0;i<11;i++){
    const b=Buffer.alloc(32);
    for(let w=0;w<8;w++)b.writeUInt32LE(e.parity_word(i,w)>>>0,w*4);
    result.push(i+' '+b.toString('hex'));
  }
  assert.deepEqual(result,expected);
  assert.equal(e.parity_word(11,0),0);
  assert.equal(e.parity_word(0,8),0);
  return result;
}
console.log(run().join('\n'));
run();
console.log('PASS 11/11 digests across native, WASM and independent JS oracle; 8 block sizes; 98,456 stereo frame comparisons per Rust fixture run; repeated WASM execution PASS');
