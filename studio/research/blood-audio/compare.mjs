// Equal arithmetic shadow kernels, caller-provided trusted finite disjoint buffers.
// Node host microbenchmark only; not an end-to-end project or AudioWorklet test.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const [bloodPath,rustPath]=process.argv.slice(2);
function load(path){const m=new WebAssembly.Module(fs.readFileSync(path));assert.equal(WebAssembly.Module.imports(m).length,0);const e=new WebAssembly.Instance(m,{}).exports;e.__wasm_call_ctors?.();return e;}
const b=load(bloodPath),r=load(rustPath),MAX=8192;
const bp=[0,1,2].map(()=>b.blood_alloc(MAX*4,16)>>>0);
const rp=[0,1,2].map(i=>r.blend_ptr(i)>>>0);
assert(bp.every(Boolean)&&rp.every(Boolean));
function views(e,p){return p.map(x=>new Float32Array(e.memory.buffer,x,MAX));}
const bv=views(b,bp),rv=views(r,rp);
const src=new Float32Array(MAX),rep=new Float32Array(MAX),out=new Float32Array(MAX);
for(let i=0;i<MAX;i++){src[i]=i%17===0?-0:Math.fround(Math.sin(i*.017)*.6);rep[i]=i%19===0?-0:Math.fround(Math.cos(i*.03)*.9);}
for(const v of [bv,rv]){v[0].set(src);v[1].set(rep);}
function js(start,total,fade,n){for(let i=0;i<n/2;i++){const j=start+i,edge=Math.min(j,total-1-j),w=fade===0||edge>=fade?1:edge/fade;for(let ch=0;ch<2;ch++){const k=i*2+ch;out[k]=Math.fround(src[k]*(1-w)+rep[k]*w);}}return n/2;}
const blood=(s,t,f,n)=>b.blend(s,t,f,bp[0],n,bp[1],n,bp[2],n);
const rust=(s,t,f,n)=>r.blend(s,t,f,n);
let compared=0,cases=0,negatives=0;
for(const frames of [1,7,128,512,4096])for(const start of [0,1,4093,8192]){
 const total=16384;for(const fade of [0,1,960,8192]){
   const n=frames*2;assert.equal(blood(start,total,fade,n),frames);assert.equal(rust(start,total,fade,n),frames);js(start,total,fade,n);
   for(let k=0;k<n;k++){assert(Object.is(bv[2][k],out[k]));assert(Object.is(rv[2][k],out[k]));}
   cases++;compared+=frames;
 }}
for(const [s,t,f,n,err] of [[-1,16,0,2,-1],[0,16,9,2,-1],[0,16,0,3,-2],[0,16,0,0,-2],[16,16,0,2,-3]]){
 bv[2].fill(123);rv[2].fill(123);assert.equal(blood(s,t,f,n),err);assert.equal(rust(s,t,f,n),err);assert(bv[2].every(x=>x===123));assert(rv[2].every(x=>x===123));negatives++;
}
const runs=[];const fns=[js,blood,rust],labels=['js','blood','rust'];
for(const frames of [128,512,4096]){
 const n=frames*2,calls=2000;
 function batch(fn){const t=performance.now();let sum=0;for(let i=0;i<calls;i++)sum+=fn((i*13)%8192,16384,4096,n);assert.equal(sum,calls*frames);return performance.now()-t;}
 for(let i=0;i<2;i++)for(const fn of fns)batch(fn);
 const values=Object.fromEntries(labels.map(l=>[l,[]]));
 for(let i=0;i<9;i++)for(let j=0;j<3;j++){const k=(i+j)%3;values[labels[k]].push(batch(fns[k]));}
 const median_ms=Object.fromEntries(labels.map(l=>[l,values[l].slice().sort((a,b)=>a-b)[4]]));
 runs.push({frames,calls,median_ms,values});
}
for(const p of bp)b.blood_free(p,MAX*4);
console.log(JSON.stringify({status:'PASS',cases,stereo_frames_compared_per_kernel:compared,negative_controls:negatives,blood_bytes:fs.statSync(bloodPath).size,rust_bytes:fs.statSync(rustPath).size,runs,scope:'Node host finite arithmetic microkernel; buffers preallocated, no hashing, storage or browser callback'},null,2));
