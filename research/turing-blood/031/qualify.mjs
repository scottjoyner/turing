// Synthetic cross-implementation qualification; no historical timing or live admission.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import * as old from '../../offline-r17/web/selected-browser/artifact-reference.mjs';
import * as next from '../../offline-r17/web/selected-browser/artifact.mjs';
import {render as before} from '../../offline-r17/web/selected-navigation/perspective-canonical.mjs';
import {render as after} from '../../offline-r17/web/selected-navigation/perspective-r56d4b.mjs';
const corners=[[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]];
const region={min:[-2176,-2176,-2176],max:[2176,2176,2176]};
function mesh(rows){
 const v=[],t=[],f=[],seen=new Map();rows.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3]);
 for(const [x,y,z,d] of rows){const ids=corners[d].map(q=>{const p=[x+q[0],y+q[1],z+q[2]],k=p.join(',');if(!seen.has(k)){seen.set(k,v.length/3);v.push(...p);}return seen.get(k);});t.push(...[0,1,2,0,2,3].map(i=>ids[i]));f.push(x,y,z,d);}
 return {vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f),selection:{seq:2,tag:'1'.repeat(64)},frame:{seq:1,tag:'2'.repeat(64)},head:{seq:1,tag:'3'.repeat(64)},stateHash:'4'.repeat(64),objectDigest:'5'.repeat(64),cell:.125};
}
function grid(n,z){return Array.from({length:n*n},(_,i)=>[i%n-Math.floor(n/2),Math.floor(i/n)-Math.floor(n/2),z,4]);}
const fixtures=[[],Array.from({length:6},(_,d)=>[0,0,5,d]),grid(8,8),grid(32,20),grid(96,100),[[-2176,-2176,-2176,0],[2175,2175,2175,5]]];
const valid=[];let faces=0;
for(const rows of fixtures){const m=mesh(rows),a=await old.encodeMesh(m,region),b=await next.encodeMesh(m,region);assert.deepEqual(a,b);const x=await old.decodeMesh(a.bytes,a.pin),y=await next.decodeMesh(b.bytes,b.pin);assert.deepEqual(x,y);valid.push({...a,mesh:x});faces+=x.header.faces;}
const b=valid[3],h=b.mesh.header,start=12+new DataView(b.bytes.buffer).getUint32(8,true),idx=start+6*h.vertices,face=idx+4*h.indices;
const controls=[];
async function reject(name,bytes,pin){const errors=[];for(const f of [old.decodeMesh,next.decodeMesh]){try{await f(bytes,pin);errors.push('accepted');}catch(e){errors.push(e.message);}}assert.notEqual(errors[0],'accepted');assert.equal(errors[0],errors[1]);controls.push({name,error:errors[0]});}
async function mutate(name,fn){const bytes=b.bytes.slice();fn(new DataView(bytes.buffer),bytes);await reject(name,bytes,{...b.pin,digest:await next.sha(bytes)});}
await reject('wrong digest',b.bytes,{...b.pin,digest:'f'.repeat(64)});
await reject('wrong external receipt',b.bytes,{...b.pin,receipt:{...b.pin.receipt,stateHash:'e'.repeat(64)}});
await reject('wrong external bounds',b.bytes,{...b.pin,bounds:{min:[-2175,-2176,-2176],max:region.max}});
await mutate('duplicate vertex',(v,a)=>a.set(a.subarray(start,start+6),start+6));
await mutate('vertex bounds',v=>v.setInt16(start,32767,true));
await mutate('index range',v=>v.setUint32(idx,h.vertices,true));
await mutate('wrong corner',v=>v.setUint32(idx,(v.getUint32(idx,true)+1)%h.vertices,true));
await mutate('face direction',v=>v.setInt16(face+6,6,true));
await mutate('face order',(v,a)=>a.set(a.subarray(face,face+8),face+8));
const trunc=b.bytes.slice(0,-1);await reject('truncated',trunc,{...b.pin,digest:await next.sha(trunc)});
let frames=0,clipped=0,visits=0;
function compare(m,c){const a=before(m,c),b=after(m,c);assert.deepEqual(a,b);frames++;clipped+=a.clipped;visits+=a.visits;}
const cases=[];
for(const x of valid.slice(1,4))for(const yaw of [-3,0,3])for(const z of [-2,0,4]){const c={x:0,y:0,z,yaw};compare(x.mesh,c);cases.push([x.mesh,c]);}
let seed=0x823b1c;function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;}
for(let i=0;i<240;i++){const v=new Float32Array(18);for(let j=0;j<18;j+=3){v[j]=Math.round((random()*10-5)*4)/4;v[j+1]=Math.round((random()*10-5)*4)/4;v[j+2]=Math.round((random()*5-1)*4)/4;}if(i%4===0)v.set(v.subarray(0,9),9);if(i%7===0)v.set(v.subarray(0,3),3);compare({vertices:v,triangles:new Uint32Array([0,1,2,0,2,1,3,4,5,3,5,4]),faceRows:new Int32Array([0,0,0,i%6,0,0,0,(i+1)%6])},{x:i%3-1,y:0,z:i%5-2,yaw:i%7-3});}
for(const f of [before,after]){assert.throws(()=>f(valid[1].mesh,{x:9,y:0,z:0,yaw:0}),/camera bounds/);assert.throws(()=>f({vertices:new Float32Array(65537*3),triangles:new Uint32Array(0),faceRows:new Int32Array(0)},{x:0,y:0,z:0,yaw:0}),/geometry budget/);}
let sink=0;async function decode(fn){const t=performance.now();for(const e of valid){const x=await fn(e.bytes,e.pin);sink+=x.triangles.length;}return performance.now()-t;}
function raster(fn){const t=performance.now();for(const [m,c] of cases){const x=fn(m,c);sink+=x.visits;}return performance.now()-t;}
for(let i=0;i<3;i++){await decode(old.decodeMesh);await decode(next.decodeMesh);raster(before);raster(after);}
const pairs=[];for(let i=0;i<11;i++){let a,b,c,d;if(i%2){b=await decode(next.decodeMesh);a=await decode(old.decodeMesh);d=raster(after);c=raster(before);}else{a=await decode(old.decodeMesh);b=await decode(next.decodeMesh);c=raster(before);d=raster(after);}pairs.push({decodeBeforeMs:a,decodeAfterMs:b,rasterBeforeMs:c,rasterAfterMs:d});}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const medians=Object.fromEntries(Object.keys(pairs[0]).map(k=>[k,median(pairs.map(p=>p[k]))]));
console.log(JSON.stringify({status:'PASS',scope:'synthetic-local',node:process.version,assets:valid.length,faces,controls,frames,pixelPositions:frames*128*128,depthPositions:frames*128*128,facePositions:frames*128*128,clipped,visits,rendererRefusalChecks:4,decodeCasesPerBatch:valid.length,rasterCasesPerBatch:cases.length,medians,pairs,sink,productionAdmission:false},null,2));
