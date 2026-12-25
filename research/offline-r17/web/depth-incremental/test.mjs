import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {encode,digest} from '../depth-ingest/format.mjs';
import {createSeries as replay} from '../depth-ingest/series.mjs';
import {createSeries} from './series.mjs';
const read=async p=>new Uint8Array(await readFile(new URL(p,import.meta.url)));
const wasm=await read('./fusion.wasm'),pin=await digest(wasm),old=await read('../poc013/fusion.wasm'),oldPin=await digest(old);
const frame=(seq,over={})=>({seq,width:4,height:4,fx:4,fy:4,cx:1.5,cy:1.5,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth:new Array(16).fill(4),...over});
async function add(s,f,h=s.snapshot().head){const b=encode(f);return s.append(b,await digest(b),h);}
const directions=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
function oracle(frames){
 const counts=new Map(),accepted=[];for(const f of frames){let n=0;for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  const d=f.depth[y*f.width+x];if(!d)continue;const p=[(x-f.cx)*d/f.fx,(y-f.cy)*d/f.fy,d,1];
  const q=[0,1,2].map(i=>Math.floor(p.reduce((s,v,j)=>s+v*f.pose[i*4+j],0)/f.cell+16));
  if(q.some(v=>v<0||v>=32))continue;const k=q.join(',');counts.set(k,(counts.get(k)||0)+1);n++;
 }accepted.push(n);}
 const voxels=[...counts].map(([k,n])=>[...k.split(',').map(Number),n]).sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]);
 const faces=[];for(const [x,y,z] of voxels)for(const [d,[dx,dy,dz]] of directions.entries())if(!counts.has([x+dx,y+dy,z+dz].join(',')))faces.push([x,y,z,d]);
 const coarse=Array.from({length:6},(_,l)=>{const side=32>>l,a=new Array(side**3).fill(0);for(const [x,y,z] of voxels)a[((z>>l)*side+(y>>l))*side+(x>>l)]++;return a;});
 return {accepted,voxels,faces,coarse};
}
test('fresh holdout: incremental, legacy replay and independent FP64 oracle agree',async()=>{
 let seed=3401,comparisons=0,samples=0,replaySamples=0,observations=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 for(let j=0;j<8;j++){const a=await createSeries(wasm,pin),b=await replay(old,oldPin),frames=[];let local=0;
  for(let i=1;i<=8;i++){const width=1+rand(8),height=1+rand(8),tx=rand(7)-3,ty=rand(7)-3,tz=rand(3)-1,rot=rand(2),pose=rot?[0,-1,0,tx,1,0,0,ty,0,0,1,tz]:[1,0,0,tx,0,1,0,ty,0,0,1,tz];
   const f=frame(i,{width,height,fx:4,fy:8,cx:1.5,cy:2.5,cell:.5,pose,depth:Array.from({length:width*height},()=>rand(17)*.5)});frames.push(f);local+=f.depth.length;replaySamples+=local;
   const out=await add(a,f),baseline=await add(b,f),expected=oracle(frames);assert.deepEqual(out.result,expected);assert.deepEqual(out.result,baseline.result);
   comparisons+=expected.coarse.flat().length+expected.voxels.length+expected.faces.length+expected.accepted.length;
  }samples+=local;assert.equal(a.metrics().projectedSamples,local);observations+=a.snapshot().result.accepted.reduce((a,b)=>a+b,0);
  const again=await createSeries(wasm,pin);for(const f of frames)await add(again,f);assert.deepEqual(again.snapshot(),a.snapshot());
 }console.log(JSON.stringify({suite:'holdout',series:8,frames:64,comparisons,observations,samples,replaySamples}));
});
test('all 65536 observations survive sixteen frames; original saturating replay refuses final frame',async()=>{
 const a=await createSeries(wasm,pin),b=await replay(old,oldPin),f=i=>frame(i,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)});
 for(let i=1;i<=15;i++){assert.deepEqual((await add(a,f(i))).result,(await add(b,f(i))).result);}
 const before=b.snapshot();await assert.rejects(add(b,f(16)),/conservation/);assert.deepEqual(b.snapshot(),before);
 const out=await add(a,f(16));assert.deepEqual(out.result.voxels,[[16,16,17,65536]]);assert.equal(out.result.accepted.reduce((x,y)=>x+y,0),65536);assert.equal(out.result.faces.length,6);assert.equal(a.metrics().projectedSamples,65536);await assert.rejects(add(a,f(16)),/capacity/);
 console.log(JSON.stringify({suite:'saturation',frames:16,observations:65536,incrementalSamples:65536,replaySamples:557056,memory:a.metrics().linearMemoryBytes}));
});
test('raw WASM staging: missing samples, abort, overflow and stale input are atomic',async()=>{
 const m=(await WebAssembly.instantiate(wasm)).instance.exports;const p=frame(1).pose;
 function start(){assert.equal(m.begin_frame(),0);p.forEach((v,i)=>assert.equal(m.put_pose(i,v),0));}
 function full(){start();for(let i=0;i<4096;i++)assert.equal(m.put_depth(i,1),0);return m.stage_frame(64,64,4096,4096,0,0,1);}
 m.reset();assert.equal(m.commit_frame(),-1);start();assert.equal(m.begin_frame(),-1);assert.equal(m.put_depth(0,1),0);assert.equal(m.stage_frame(2,1,4,4,0,0,1),-1);assert.equal(m.count(16,16,17),0);
 assert.equal(full(),4096);assert.equal(m.count(16,16,17),4096);assert.equal(m.put_depth(0,2),-1);m.abort_frame();assert.equal(m.count(16,16,17),0);assert.equal(m.commit_frame(),-1);
 for(let i=0;i<16;i++){assert.equal(full(),4096);assert.equal(m.commit_frame(),0);}assert.equal(m.count(16,16,17),65536);assert.equal(full(),-2);assert.equal(m.count(16,16,17),65536);assert.equal(m.commit_frame(),-1);
 m.reset();assert.equal(m.count(16,16,17),0);assert.throws(()=>m.memory.grow(1));
});
test('host CAS, caller mutation, invalid digest and calibration preserve committed state',async()=>{
 const a=await createSeries(wasm,pin),h=a.snapshot().head,b=encode(frame(1)),hash=await digest(b),p=a.append(b,hash,h);b.fill(0);await assert.rejects(a.append(b,hash,h),/busy/);const out=await p;
 await assert.rejects(add(a,frame(2),h),/stale/);await assert.rejects(add(a,frame(1)),/sequence/);await assert.rejects(add(a,frame(2,{cell:2})),/cell/);await assert.rejects(a.append(encode(frame(2)),'0'.repeat(64),out.head),/digest/);
 assert.deepEqual(a.snapshot(),out);assert.equal(a.metrics().projectedSamples,16);out.result.voxels[0][3]=99;assert.notEqual(a.snapshot().result.voxels[0][3],99);await add(a,frame(2));assert.equal(a.metrics().projectedSamples,32);
 await assert.rejects(createSeries(old,oldPin),/ABI/);await assert.rejects(createSeries(wasm,'0'.repeat(64)),/digest/);
});
