import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fitPose} from './pose.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {createWorld} from '../depth-chunks/world.mjs';
const pts=[[-1,-2,1],[2,-1,3],[1,3,2],[-2,1,4],[0,0,1],[3,2,5],[-3,-1,2],[1,-3,4]];
const transform=(p,R,t)=>R.map((r,i)=>r.reduce((s,x,k)=>s+x*p[k],t[i]));
function errors(f,R,t){
 const r=f.pose.filter((_,i)=>i%4!==3),want=R.flat(),te=Math.hypot(...t.map((v,i)=>v-f.pose[4*i+3]));
 const re=Math.hypot(...r.map((v,i)=>v-want[i]));return {re,te};
}
function rand(seed){return ()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};}
test('32 independently seeded non-axis rigid transforms recover exact pose',()=>{
 const n=rand(552903);let re=0,te=0;
 for(let i=0;i<32;i++){
  const a=n()*6.2-3.1,b=n()*2-1,c=n()*6.2-3.1;
  const A=Math.cos(a),B=Math.sin(a),C=Math.cos(b),D=Math.sin(b),E=Math.cos(c),F=Math.sin(c);
  const R=[[A*C,A*D*F-B*E,A*D*E+B*F],[B*C,B*D*F+A*E,B*D*E-A*F],[-D,C*F,C*E]],t=[n()*4-2,n()*4-2,n()*4-2];
  const w=pts.map(p=>transform(p,R,t)),f=fitPose(pts,w),e=errors(f,R,t);
  assert.ok(e.re<1e-10);assert.ok(e.te<1e-10);assert.ok(f.rms<1e-10);assert.deepEqual(fitPose(pts,w),f);re=Math.max(re,e.re);te=Math.max(te,e.te);
 }
 console.log(JSON.stringify({exactCases:32,correspondences:256,maxRotationFrobeniusError:re,maxTranslationError:te}));
});
test('noisy correspondences measured; reject large outlier, reflected geometry and degeneracy',()=>{
 const R=[[0,-1,0],[1,0,0],[0,0,1]],t=[.25,-.5,.125],n=rand(552904);
 const w=pts.map(p=>transform(p,R,t).map(x=>x+(n()-.5)*.004)),f=fitPose(pts,w),e=errors(f,R,t);
 assert.ok(e.re<.005);assert.ok(e.te<.005);assert.ok(f.rms<.004);
 const bad=w.map(p=>p.slice());bad[0][0]+=1;assert.throws(()=>fitPose(pts,bad),/residual/);
 assert.throws(()=>fitPose(pts,pts.map(([x,y,z])=>[-x,y,z])),/residual/);
 const line=Array.from({length:8},(_,i)=>[i,0,0]);assert.throws(()=>fitPose(line,line),/collinear/);
 const same=Array.from({length:4},()=>[0,0,0]);assert.throws(()=>fitPose(same,same),/degenerate/);
 assert.throws(()=>fitPose(pts,pts.slice(1)),/budget/);assert.throws(()=>fitPose(pts,pts,{maxRms:0}),/budget/);
 console.log(JSON.stringify({noisyRotationFrobeniusError:e.re,noisyTranslationError:e.te,noisyRms:f.rms,noisyMaxResidual:f.maxResidual}));
});
test('fitted pose enters actual depth packet and WASM projector with independent oracle',async()=>{
 const R=[[0,-1,0],[1,0,0],[0,0,1]],t=[.25,-.25,.125],w=pts.map(p=>transform(p,R,t)),f=fitPose(pts,w);
 // Coordinates deliberately away from voxel boundaries: no hidden snapping of fit.
 const d=Array(4096).fill(0),spots=[[10,11,2.125],[21,23,2.125],[40,41,2.125],[52,50,2.125]];
 for(const [x,y,z] of spots)d[y*64+x]=z;
 const bytes=encode({seq:1,width:64,height:64,fx:64,fy:64,cx:31.5,cy:31.5,cell:.125,pose:f.pose,depth:d});
 const m=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),world=await createWorld(m,await digest(m)),out=await world.append(bytes,await digest(bytes),world.snapshot().head);
 const expected=spots.map(([x,y,z])=>[Math.floor((-(y-31.5)*z/64+.25)*8),Math.floor(((x-31.5)*z/64-.25)*8),Math.floor((z+.125)*8),1]).sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]);
 assert.deepEqual(out.result.voxels,expected);assert.equal(out.result.accepted[0],4);
 console.log(JSON.stringify({projectionParity:true,accepted:4,wireBytes:bytes.length}));
});
