import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {encode,digest} from '../depth-ingest/format.mjs';
import {createWorld} from './world.mjs';
const wasm=new Uint8Array(await readFile(new URL('./project.wasm',import.meta.url))),pin=await digest(wasm);
const frame=(seq,over={})=>({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth:[1,1,1,1],...over});
const add=async(w,f,h=w.snapshot().head)=>{const b=encode(f);return w.append(b,await digest(b),h);};
const sort=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0],key=p=>p.join(','),chunk=p=>p.map(v=>Math.floor(v/8));
function oracle(frames){
 const vox=new Map(),accepted=[];
 for(const f of frames){let n=0;for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  const d=f.depth[y*f.width+x];if(d===0)continue;const camera=[(x-f.cx)*d/f.fx,(y-f.cy)*d/f.fy,d,1];
  const p=[0,1,2].map(i=>Math.floor(camera.reduce((s,v,j)=>s+v*f.pose[i*4+j],0)/f.cell));if(p.some(v=>v< -128||v>=128))continue;
  const k=key(p);vox.set(k,(vox.get(k)||0)+1);n++;
 }accepted.push(n);}
 const voxels=[...vox].map(([k,n])=>[...k.split(',').map(Number),n]).sort(sort),faces=[],groups=new Map(),edges=new Map();
 for(const v of voxels){const p=v.slice(0,3),c=chunk(p);groups.set(key(c),(groups.get(key(c))||0)+1);for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){const q=[...p];q[axis]+=sign;if(!vox.has(key(q)))faces.push([...p,axis*2+(sign===1?1:0)]);else{const other=chunk(q);if(sort(c,other)<0)edges.set(key(c)+'|'+key(other),[c,other]);}}}
 const coarse=Array.from({length:6},(_,l)=>{const g=new Map();for(const v of voxels){const k=key(v.slice(0,3).map(x=>Math.floor(x/2**l)));g.set(k,(g.get(k)||0)+1);}return [...g].map(([k,n])=>[...k.split(',').map(Number),n]).sort(sort);});
 return {accepted,voxels,faces,chunks:[...groups].map(([k,n])=>[...k.split(',').map(Number),n]).sort(sort),edges:[...edges.values()].sort((a,b)=>sort(a[0],b[0])||sort(a[1],b[1])),coarse};
}
test('signed chunk seams suppress internal faces and create graph edges',async()=>{
 const w=await createWorld(wasm,pin),f=frame(1),out=await add(w,f);assert.deepEqual(out.result,oracle([f]));assert.equal(out.result.faces.length,18);assert.deepEqual(out.result.edges,[[[-1,0,0],[0,0,0]]]);assert.equal(out.result.chunks.length,2);
 const g=frame(2,{pose:[1,0,0,8,0,1,0,0,0,0,1,0]}),two=await add(w,g);assert.deepEqual(two.result,oracle([f,g]));assert.equal(two.result.chunks.length,3);assert.equal(two.result.edges.length,2);console.log(JSON.stringify({seamChunks:3,edges:2,faces:two.result.faces.length}));
});
test('seeded independent FP64 holdout and deterministic replay',async()=>{
 let seed=3801,comparisons=0,observations=0,maxChunks=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
 for(let s=0;s<8;s++){const w=await createWorld(wasm,pin),frames=[];for(let i=1;i<=8;i++){const tx=rand(65)-32,ty=rand(9)-4,tz=rand(9)-4,rot=rand(2),f=frame(i,{width:4,height:4,fx:4,fy:4,cx:1.5,cy:1.5,cell:1,pose:rot?[0,-1,0,tx,1,0,0,ty,0,0,1,tz]:[1,0,0,tx,0,1,0,ty,0,0,1,tz],depth:Array.from({length:16},()=>rand(9)*.5)});frames.push(f);const actual=await add(w,f),expected=oracle(frames);assert.deepEqual(actual.result,expected);comparisons+=expected.accepted.length+expected.voxels.length+expected.faces.length+expected.chunks.length+expected.edges.length+expected.coarse.reduce((n,a)=>n+a.length,0);}
 const replay=await createWorld(wasm,pin);for(const f of frames)await add(replay,f);assert.deepEqual(replay.snapshot(),w.snapshot());observations+=w.snapshot().result.accepted.reduce((a,b)=>a+b,0);maxChunks=Math.max(maxChunks,w.metrics().occupiedChunks);}
 console.log(JSON.stringify({series:8,frames:64,comparisons,observations,maxChunks}));
});
test('chunk budget refusal is atomic, including a partly admitted frame',async()=>{
 const w=await createWorld(wasm,pin,{maxChunks:1}),a=frame(1,{width:1,cx:0,depth:[1]}),one=await add(w,a);await assert.rejects(add(w,frame(2)),/chunk capacity/);assert.deepEqual(w.snapshot(),one);assert.equal(w.metrics().occupiedChunks,1);await add(w,frame(2,{width:1,cx:0,depth:[1]}));assert.equal(w.snapshot().result.voxels[0][3],2);
});
test('widened count, bounds, frame digest and caller mutation',async()=>{
 const w=await createWorld(wasm,pin),f=i=>frame(i,{width:64,height:64,fx:4096,fy:4096,cx:0,cy:0,depth:new Array(4096).fill(1)});for(let i=1;i<=16;i++)await add(w,f(i));assert.deepEqual(w.snapshot().result.voxels,[[0,0,1,65536]]);await assert.rejects(add(w,f(16)),/capacity/);assert.equal(w.metrics().linearMemoryBytes,262144);
 const b=await createWorld(wasm,pin),v=encode(frame(1)),h=b.snapshot().head,hash=await digest(v),pending=b.append(v,hash,h);v.fill(0);await assert.rejects(b.append(v,hash,h),/busy/);const one=await pending;await assert.rejects(add(b,frame(2),h),/stale/);await assert.rejects(b.append(encode(frame(2)),'0'.repeat(64),one.head),/digest/);await assert.rejects(add(b,frame(2,{cell:2})),/cell/);assert.deepEqual(b.snapshot(),one);one.result.voxels[0][3]=99;assert.notEqual(b.snapshot().result.voxels[0][3],99);
 const c=await createWorld(wasm,pin);const out=await add(c,frame(1,{width:1,cx:0,depth:[1],pose:[1,0,0,128,0,1,0,0,0,0,1,0]}));assert.deepEqual(out.result.accepted,[0]);assert.deepEqual(out.result.voxels,[]);await assert.rejects(createWorld(wasm,pin,{maxChunks:65}),/budget/);await assert.rejects(createWorld(wasm,'0'.repeat(64)),/digest/);
});
