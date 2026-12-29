import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parse,encode,digest} from '../depth-ingest/format.mjs';
import {createWorld} from '../depth-chunks/world.mjs';
const dir=process.argv[2],moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const world=await createWorld(moduleBytes,moduleHash),expected=new Map();
const spots=[[0,0,2],[31,31,2],[32,32,2],[63,63,2],[0,63,4],[63,0,4],[1,1,128]];
const poses=[[1,0,0,0,0,1,0,0,0,0,1,0],[0,-1,0,.25,1,0,0,-.25,0,0,1,.125],[1,0,0,-.25,0,1,0,.25,0,0,1,0],[0,1,0,0,-1,0,0,0,0,0,1,-.125]];
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
let head=world.snapshot().head,total=0,checks=0;
for(let i=0;i<4;i++){
 const b=new Uint8Array(await readFile(join(dir,'frame-'+(i+1)+'.bin'))),r=JSON.parse(await readFile(join(dir,'frame-'+(i+1)+'.json'),'utf8')),f=parse(b),depth=Array(4096).fill(0);
 for(const [x,y,z] of spots)depth[y*64+x]=z;
 const want={width:64,height:64,seq:i+1,fx:64,fy:64,cx:31.5,cy:31.5,cell:.125,pose:poses[i],depth};
 assert.deepEqual(f,want);assert.deepEqual(encode(want),b);assert.equal(await digest(b),r.depth_frame_sha256);assert.equal(r.sequence,i+1);assert.equal(r.nonzero_samples,7);
 let accepted=0;
 for(const [x,y,z] of spots){
  // Closed-form binary-exact coordinates for the fixture; independent of C projection.
  const X=(2*x-63)*z/128,Y=(2*y-63)*z/128;
  const v=i===0?[X,Y,z]:i===1?[-Y+.25,X-.25,z+.125]:i===2?[X-.25,Y+.25,z]:[Y,-X,z-.125];
  const q=v.map(x=>Math.floor(x*8));checks++;
  if(q.some(x=>x< -128||x>=128))continue;
  const k=q.join(',');expected.set(k,(expected.get(k)||0)+1);accepted++;
 }
 const out=await world.append(b,r.depth_frame_sha256,head);head=out.head;total+=accepted;
 assert.equal(out.result.accepted[i],accepted);
 assert.deepEqual(out.result.voxels,[...expected].map(([k,n])=>[...k.split(',').map(Number),n]).sort(order));
}
console.log(JSON.stringify({frames:4,wireBytes:4*16480,wireParity:4,analyticSamples:checks,accepted:total,occupied:expected.size,wasmModuleHash:moduleHash}));
