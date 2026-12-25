import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {encode,parse,digest} from './format.mjs';
import {createSeries} from './series.mjs';
const wasm=new Uint8Array(await readFile(new URL('../poc013/fusion.wasm',import.meta.url))),pin=await digest(wasm);
const frame=(seq,over={})=>({seq,width:4,height:4,fx:4,fy:4,cx:1.5,cy:1.5,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth:new Array(16).fill(4),...over});
const directions=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
// Independent double-precision geometry oracle for exactly representable fixtures.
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
async function add(s,f,h=s.snapshot().head){const b=encode(f);return s.append(b,await digest(b),h);}
test('calibrated translated and rotated plane observations: all voxels, faces and six levels',async()=>{
 const s=await createSeries(wasm,pin),frames=[frame(1),frame(2,{pose:[1,0,0,1,0,1,0,0,0,0,1,0]}),frame(3,{pose:[0,-1,0,0,1,0,0,0,0,0,1,0]}),frame(4,{depth:[0,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4]}),frame(5,{pose:[1,0,0,100,0,1,0,0,0,0,1,0]})];
 let checks=0;for(let i=0;i<frames.length;i++){const actual=await add(s,frames[i]),expected=oracle(frames.slice(0,i+1));assert.deepEqual(actual.result,expected);checks+=expected.coarse.flat().length+expected.voxels.length+expected.faces.length+expected.accepted.length;}
 const final=s.snapshot(),other=await createSeries(wasm,pin);for(const f of frames)await add(other,f);assert.deepEqual(other.snapshot(),final);
 console.log(JSON.stringify({suite:'plane',frames:5,accepted:final.result.accepted,occupied:final.result.voxels.length,faces:final.result.faces.length,coarseCells:final.result.coarse.flat().length,structuralComparisons:checks,head:final.head}));
});
test('independent multi-frame holdout: deterministic binary-grid poses, depth and calibration',async()=>{
 let seed=302,checks=0,observations=0,faces=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 for(let j=0;j<12;j++){const s=await createSeries(wasm,pin),frames=[];for(let i=1;i<=4;i++){
  const width=1+rand(8),height=1+rand(8),tx=rand(7)-3,ty=rand(7)-3,tz=rand(3)-1,rot=rand(2),pose=rot?[0,-1,0,tx,1,0,0,ty,0,0,1,tz]:[1,0,0,tx,0,1,0,ty,0,0,1,tz];
  const f=frame(i,{width,height,fx:4,fy:8,cx:1.5,cy:2.5,cell:.5,pose,depth:Array.from({length:width*height},()=>rand(17)*.5)});frames.push(f);const out=await add(s,f),expected=oracle(frames);assert.deepEqual(out.result,expected);checks+=expected.coarse.flat().length+expected.voxels.length+expected.faces.length+expected.accepted.length;}
  const r=s.snapshot().result;observations+=r.accepted.reduce((a,b)=>a+b,0);faces+=r.faces.length;
 }console.log(JSON.stringify({suite:'holdout',series:12,frames:48,structuralComparisons:checks,observations,faces}));
});
test('binary admission rejects corrupt calibration, improper poses and malformed depth',async()=>{
 const b=encode(frame(1));assert.deepEqual(parse(b),frame(1));
 for(const f of [frame(1,{fx:0}),frame(1,{cell:0}),frame(1,{pose:[2,0,0,0,0,1,0,0,0,0,1,0]}),frame(1,{pose:[-1,0,0,0,0,1,0,0,0,0,1,0]}),frame(1,{depth:[NaN,...new Array(15).fill(4)]}),frame(1,{seq:17})])assert.throws(()=>encode(f));
 for(const [offset,value] of [[0,0],[14,1],[88,1],[10,65]]){const x=b.slice();x[offset]=value;assert.throws(()=>parse(x),/format/);}
 assert.throws(()=>parse(b.slice(0,-1)),/format/);assert.throws(()=>parse(new Uint8Array([...b,0])),/format/);assert.throws(()=>parse(new Uint8Array(new SharedArrayBuffer(b.length))),/bytes/);
 const x=b.slice();new DataView(x.buffer).setFloat32(96,Infinity,true);assert.throws(()=>parse(x),/depth/);
});
test('atomic append, trusted digest, sequence, capacity and snapshot isolation',async()=>{
 const s=await createSeries(wasm,pin),before=s.snapshot(),b=encode(frame(1)),h=await digest(b),pending=s.append(b,h,before.head);b.fill(0);await assert.rejects(s.append(b,h,before.head),/busy/);const one=await pending;
 await assert.rejects(add(s,frame(2),before.head),/stale/);await assert.rejects(add(s,frame(1)),/sequence/);await assert.rejects(add(s,frame(2,{cell:2})),/cell/);await assert.rejects(s.append(encode(frame(2)),'0'.repeat(64),one.head),/digest/);assert.deepEqual(s.snapshot(),one);
 const bad=encode(frame(2));bad[88]=1;await assert.rejects(s.append(bad,await digest(bad),one.head),/format/);assert.deepEqual(s.snapshot(),one);
 one.result.voxels[0][3]=999;assert.notEqual(s.snapshot().result.voxels[0][3],999);
 for(let i=2;i<=16;i++)await add(s,frame(i));await assert.rejects(add(s,frame(16)),/capacity/);assert.equal(s.snapshot().head.seq,16);
 const invalid=wasm.slice();invalid[0]^=1;await assert.rejects(createSeries(invalid,pin),/digest/);
 const empty=Uint8Array.of(0,97,115,109,1,0,0,0);await assert.rejects(createSeries(empty,await digest(empty)),/ABI/);
});
test('saturation is refused atomically rather than silently losing observations',async()=>{
 const s=await createSeries(wasm,pin),f=i=>frame(i,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)});
 for(let i=1;i<=15;i++)await add(s,f(i));const before=s.snapshot();assert.equal(before.result.voxels[0][3],61440);
 await assert.rejects(add(s,f(16)),/conservation/);assert.deepEqual(s.snapshot(),before);console.log(JSON.stringify({suite:'saturation',retained:61440,rejected:65536,head:before.head.seq}));
});
