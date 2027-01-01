// Independent analytic ray/rectangle quality gate; new synthetic worlds only.
import assert from 'node:assert/strict';
import {encodeMesh,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../../offline-r17/web/selected-navigation/perspective.mjs';
import {stagePartitions} from '../../../web/spatial-partitions.js';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
const N=128,F=96,near=.25,tag=n=>String(n).repeat(64),enc=new TextEncoder();
const actions=['right','right','turn-right','forward','right','right','turn-left','back','left','left','reset','left','left','turn-left','forward','right','reset'];
const digest=async x=>sha(enc.encode(JSON.stringify(x)));
async function make(scene){
 const entries=[],data={},rects=[];
 const specs=scene==='staggered'?
  [[-6,-2,5,3,3],[-2,-1,6,3,3],[2,-2,5,3,3],[5,-1,7,2,3],[-5,-2,10,4,4],[-1,-2,11,4,4],[3,-2,10,3,4],[7,-2,12,2,4]]:
  [[-7,-1,6,3,4],[-3,-3,5,2,3],[0,-1,7,3,3],[4,-2,5,3,3],[-6,-3,11,3,4],[-2,-2,9,4,4],[2,-3,12,4,4],[7,-1,10,2,3]];
 for(const [i,[x,y,z,width,height]] of specs.entries()){
  const id='r'+i,v=[],t=[],f=[],seen=new Map();
  const vertex=(a,b)=>{const k=a+':'+b;if(!seen.has(k)){seen.set(k,v.length/3);v.push(a,b,z);}return seen.get(k);};
  for(let yy=y;yy<y+height;yy++)for(let xx=x;xx<x+width;xx++){
   const a=vertex(xx,yy),b=vertex(xx,yy+1),c=vertex(xx+1,yy+1),d=vertex(xx+1,yy);
   t.push(a,b,c,a,c,d);f.push(xx,yy,z,4);
  }
  const a=await encodeMesh({selection:{seq:2,tag:tag(1)},frame:{seq:1,tag:tag(2)},head:{seq:1,tag:tag(3)},stateHash:tag(4),objectDigest:tag(scene==='staggered'?5:9),cell:.125,vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f)},{min:[x,y,z],max:[x+width,y+height,z+1]});
  entries.push({id,bytes:a.bytes.length,pin:a.pin});data[id]=a.bytes;rects.push({x,y,z,width,height});
 }
 const catalog=await digest({version:2,partitions:entries}),source=await sha(enc.encode('turing/spatial-source/v1\0'+JSON.stringify(entries[0].pin.receipt)));
 return {m:{version:2,id:catalog,partitions:entries},data,rects,binding:{catalog,source,anchorDigest:tag(6),revision:tag(7),kernel:tag(8)}};
}
// Analytic inverse camera ray intersected against independently generated rectangles,
// not the renderer's triangles, depth buffer, selection, or mesh decoder.
function oracle(rects,c){
 const depth=new Float64Array(N*N),angle=c.yaw*Math.PI/24,cs=Math.cos(angle),sn=Math.sin(angle);
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const u=(x+.5-N/2)/F,v=(N/2-y-.5)/F,dx=cs*u+sn,dz=-sn*u+cs;
  if(Math.abs(dz)<1e-14)continue;
  for(const r of rects){
   const z=(r.z-c.z)/dz;if(z<near)continue;
   const xx=c.x+z*dx,yy=c.y+z*v;
   if(xx>=r.x-1e-9&&xx<=r.x+r.width+1e-9&&yy>=r.y-1e-9&&yy<=r.y+r.height+1e-9)depth[y*N+x]=Math.max(depth[y*N+x],1/z);
  }
 }
 return depth;
}
function coverage(frame,expected){
 let visible=0,correct=0,extra=0;
 for(let i=0;i<expected.length;i++){
  const actual=frame.depth[i],goal=expected[i];
  if(goal>0){visible++;if(actual>0&&Math.abs(actual-goal)<1e-10&&frame.pixels[4*i]===155&&frame.pixels[4*i+1]===120&&frame.pixels[4*i+2]===150&&frame.pixels[4*i+3]===255)correct++;}
  else if(actual>0)extra++;
 }
 assert.ok(visible>0,'nonempty oracle');return {visible,correct,extra};
}

import {preflight} from './feature-preflight.mjs';
const [sceneArg]=process.argv.slice(2),scene=Number(sceneArg);
const input=await make(scene===2?"staggered":"offset");
const cameras=[initial()];for(const a of actions)cameras.push(move(cameras.at(-1),a));const results=[];for(const cap of [1,2,4,8])for(const mode of ['baseline','retained'])results.push(await preflight({...input,cameras,oracle,cap,mode}));console.log(JSON.stringify({scene,results}));
