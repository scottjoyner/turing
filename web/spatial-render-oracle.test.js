import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render,move,initial} from '../research/offline-r17/web/selected-navigation/perspective.mjs';

// Independent pixel-center ray/rectangle intersection oracle. No triangle rasterization.
const N=128,near=.25,focal=96;
const rectangles=[
 {axis:2,plane:8,lo:[-4,-3,8],hi:[4,3,8],color:4},
 {axis:2,plane:5,lo:[-2,-2,5],hi:[2,2,5],color:2},
 {axis:0,plane:-3,lo:[-3,-2,-2],hi:[-3,2,9],color:0},
 {axis:2,plane:5,lo:[-2,-2,5],hi:[2,2,5],color:5},
];
function geometry(rs){
 const v=[],t=[],f=[];
 for(const r of rs){const [a,b]=[0,1,2].filter(i=>i!==r.axis),start=v.length/3;
  for(const [u,w] of [[0,0],[1,0],[1,1],[0,1]]){const p=[...r.lo];p[a]=u?r.hi[a]:r.lo[a];p[b]=w?r.hi[b]:r.lo[b];v.push(...p);}
  t.push(start,start+1,start+2,start,start+2,start+3);f.push(...r.lo,r.color);
 }
 return {vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f)};
}
function compare(rs,c){
 const got=render(geometry(rs),c),angle=c.yaw*Math.PI/24,cs=Math.cos(angle),sn=Math.sin(angle);let covered=0;
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const u=(x+.5-N/2)/focal,w=(N/2-y-.5)/focal,ray=[cs*u+sn,w,-sn*u+cs];
  const origin=[c.x,c.y,c.z];let best=-1,depth=0;
  for(const [i,r] of rs.entries()){
   if(Math.abs(ray[r.axis])<1e-14)continue;
   const z=(r.plane-origin[r.axis])/ray[r.axis];if(z<near)continue;
   if(!r.lo.every((lo,k)=>k===r.axis||(origin[k]+z*ray[k]>=lo-1e-9&&origin[k]+z*ray[k]<=r.hi[k]+1e-9)))continue;
   if(1/z>depth+1e-12){best=i;depth=1/z;}
  }
  const i=y*N+x;assert.equal(got.faces[i],best,`face at ${x},${y} camera ${JSON.stringify(c)}`);
  assert.ok(Math.abs(got.depth[i]-depth)<1e-10,`depth at ${x},${y}`);
  const k=rs[best]?.color,rgba=best<0?[18,24,34,255]:[55+25*k,180-15*k,230-20*k,255];
  for(let j=0;j<4;j++)assert.equal(got.pixels[4*i+j],rgba[j]);
  if(best>=0)covered++;
 }
 return {covered,clipped:got.clipped};
}
test('perspective depth, occlusion and coplanar tie-break match analytic rectangle rays',()=>{
 const rs=rectangles.slice(0,2).concat(rectangles[3]);let covered=0;
 for(const x of [-2,0,2])for(const yaw of [-2,0,2])covered+=compare(rs,{x,y:0,z:0,yaw}).covered;
 assert.ok(covered>0);
});
test('near-plane clipping of side rectangles matches independent rays',()=>{
 let clipped=0,covered=0;
 for(const c of [{x:0,y:0,z:0,yaw:0},{x:1,y:0,z:2,yaw:-2},{x:-1,y:0,z:3,yaw:2},{x:0,y:0,z:-1,yaw:1}]){const r=compare(rectangles,c);clipped+=r.clipped;covered+=r.covered;}
 assert.ok(clipped>0);assert.ok(covered>0);
});
test('camera navigation clamps each axis and resets independently of prior camera',()=>{
 let c=initial();for(let i=0;i<20;i++){c=move(c,'right');c=move(c,'forward');c=move(c,'turn-right');}assert.deepEqual(c,{x:8,y:0,z:4,yaw:3});
 for(let i=0;i<30;i++){c=move(c,'left');c=move(c,'back');c=move(c,'turn-left');}assert.deepEqual(c,{x:-8,y:0,z:-4,yaw:-3});assert.deepEqual(move(c,'reset'),initial());
});
