// Independent analytical visibility for axis-aligned, differently colored voxel faces.
// Synthetic fixture; no admission authority, no actual footage or live RSS bound.
import assert from 'node:assert/strict';
import {encodeMesh,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../../offline-r17/web/selected-navigation/perspective.mjs';
import {stagePartitions} from '../../../web/spatial-partitions.js';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
const N=128,F=96,near=.25,tag=n=>String(n).repeat(64),enc=new TextEncoder();
const corners=[[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]];
const actions=['right','right','turn-right','forward','forward','right','turn-left','back','left','left','reset','left','left','turn-left','forward','forward','right','reset'];
// Rectangular slabs: min corner of cell volume, cell extents, orientation.
const layouts=[
 [[[-6,-2,4],[1,4,5],1],[[5,-2,4],[1,4,5],0],[[-4,-3,3],[8,1,6],3],[[-4,-1,10],[4,3,1],4],[[0,-1,11],[4,3,1],5],[[-2,-1,5],[2,3,1],4],[[1,-1,7],[2,3,1],5],[[-3,3,4],[6,1,5],2]],
 [[[-7,-1,3],[1,4,6],1],[[6,-2,5],[1,4,6],0],[[-5,-4,4],[10,1,7],3],[[-5,-2,12],[5,4,1],4],[[0,-2,13],[5,4,1],5],[[-3,-2,6],[2,4,1],4],[[1,-1,8],[3,3,1],5],[[-4,4,5],[8,1,6],2]]
];
async function make(layout,scene){
 const entries=[],data={},rects=[];
 for(const [i,[lo,size,d]] of layout.entries()){
  const hi=lo.map((n,k)=>n+size[k]),axis=Math.floor(d/2),plane=lo[axis]+d%2;
  assert.equal(size[axis],1);
  const id='r'+i,v=[],t=[],f=[],seen=new Map();
  const vertex=p=>{const k=p.join(',');if(!seen.has(k)){seen.set(k,v.length/3);v.push(...p);}return seen.get(k);};
  for(let z=lo[2];z<hi[2];z++)for(let y=lo[1];y<hi[1];y++)for(let x=lo[0];x<hi[0];x++){
   const cell=[x,y,z],ids=corners[d].map(q=>vertex(cell.map((n,k)=>n+q[k])));
   t.push(...[0,1,2,0,2,3].map(k=>ids[k]));f.push(x,y,z,d);
  }
  const a=await encodeMesh({selection:{seq:2,tag:tag(1)},frame:{seq:1,tag:tag(2)},head:{seq:1,tag:tag(3)},stateHash:tag(4),objectDigest:tag(scene+5),cell:.125,vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f)},{min:lo,max:hi});
  entries.push({id,bytes:a.bytes.length,pin:a.pin});data[id]=a.bytes;rects.push({lo,hi,axis,plane,d});
 }
 const catalog=await sha(enc.encode(JSON.stringify({version:2,partitions:entries}))),source=await sha(enc.encode('turing/spatial-source/v1\0'+JSON.stringify(entries[0].pin.receipt)));
 return {m:{version:2,id:catalog,partitions:entries},data,rects,binding:{catalog,source,anchorDigest:tag(6),revision:tag(7),kernel:tag(8)}};
}
// Ray intersection against the original rectangle specification, not decoded
// vertices or renderer triangles. Allow equal-depth colors at geometric ties.
function oracle(rects,c){
 const depth=new Float64Array(N*N),mask=new Uint8Array(N*N),angle=c.yaw*Math.PI/24,cs=Math.cos(angle),sn=Math.sin(angle);
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const u=(x+.5-N/2)/F,v=(N/2-y-.5)/F,ray=[cs*u+sn,v,-sn*u+cs],origin=[c.x,c.y,c.z],i=y*N+x;
  for(const r of rects){
   if(Math.abs(ray[r.axis])<1e-14)continue;
   const z=(r.plane-origin[r.axis])/ray[r.axis];if(z<near)continue;
   if(!r.lo.every((lo,k)=>k===r.axis||(origin[k]+z*ray[k]>=lo-1e-9&&origin[k]+z*ray[k]<=r.hi[k]+1e-9)))continue;
   const inv=1/z;
   if(inv>depth[i]+1e-12){depth[i]=inv;mask[i]=1<<r.d;}
   else if(Math.abs(inv-depth[i])<=1e-12)mask[i]|=1<<r.d;
  }
 }
 return {depth,mask};
}
function coverage(frame,goal){
 let visible=0,correct=0,extra=0,ties=0,colorWrong=0,occludedWrong=0;
 for(let i=0;i<goal.depth.length;i++){
  const want=goal.depth[i],actual=frame.depth[i],mask=goal.mask[i];
  if(want>0){
   visible++;if(mask&(mask-1))ties++;
   if(actual>0&&Math.abs(actual-want)<1e-10){
    const d=(frame.pixels[4*i]-55)/25;
    if(Number.isInteger(d)&&d>=0&&d<=5&&(mask&(1<<d))&&frame.pixels[4*i+1]===180-15*d&&frame.pixels[4*i+2]===230-20*d&&frame.pixels[4*i+3]===255)correct++;
    else colorWrong++;
   }else if(actual>0)occludedWrong++;
  }else if(actual>0)extra++;
 }
 assert.ok(visible>0);return {visible,correct,extra,ties,colorWrong,occludedWrong};
}
const rows=[];let fullFrames=0,matchedFrames=0,fullTies=0,fullVisible=0,clipped=0;
for(const [scene,layout] of layouts.entries()){
 const {m,data,rects,binding}=await make(layout,scene);
 const full=await stagePartitions(m,m.partitions.map(x=>x.id),async id=>data[id],undefined,m.id);
 const cameras=[initial()];for(const a of actions)cameras.push(move(cameras.at(-1),a));
 const truth=cameras.map(c=>{const d=oracle(rects,c),f=render(full.mesh,c),q=coverage(f,d);assert.equal(q.correct,q.visible,JSON.stringify({scene,c,q}));assert.equal(q.extra,0);fullFrames++;fullTies+=q.ties;fullVisible+=q.visible;clipped+=f.clipped;return d;});
 for(const cap of [1,2,4,8]){
  const pair=[createSpatialRuntime(),createSpatialRuntime()],counts=[{reads:0,bytes:0},{reads:0,bytes:0}],policy={maxPartitions:cap,maxStagingBytes:6000000};
  const readers=counts.map(n=>async id=>{n.reads++;n.bytes+=data[id].length;return data[id];});
  let a=await pair[0].openStream(m,readers[0],policy,m.id),b=await pair[1].openStream(m,readers[1],policy,m.id,{binding,budget:150000});
  const quality=[];let peak=0,hits=0;
  for(let i=0;i<cameras.length;i++){
   if(i){a=await pair[0].navigateStreamed(actions[i-1]);b=await pair[1].navigateStreamed(actions[i-1],binding);}
   assert.deepEqual(a.frame,b.frame);assert.deepEqual(a.state.partitions.resident,b.state.partitions.resident);assert.deepEqual(a.state.camera,cameras[i]);matchedFrames++;
   const q=coverage(b.frame,truth[i]);assert.equal(q.extra,0);assert.equal(q.colorWrong,0);
   const p=b.state.partitions;assert.ok(p.stagingUpperBound<=6000000);peak=Math.max(peak,p.stagingUpperBound);hits+=p.cacheHits;
   quality.push({...q,bps:Math.floor(10000*q.correct/q.visible)});
  }
  const visible=quality.reduce((s,q)=>s+q.visible,0),correct=quality.reduce((s,q)=>s+q.correct,0),aggregate=Math.floor(10000*correct/visible),floor=Math.min(...quality.map(q=>q.bps));
  rows.push({scene,cap,catalog:m.id,aggregate,floor,visible,correct,quality,baseline:counts[0],retained:counts[1],cacheHits:hits,peakStagingUpperBound:peak});
  if(cap===8){assert.equal(aggregate,10000);assert.equal(floor,10000);}
 }
}
const reviews=[];
for(const scene of [0,1])for(const aggregateMin of [3000,6000,9000])for(const floorMin of [0,3000,6000,9000])for(const maxReads of [4,8,16]){
 const candidates=rows.filter(r=>r.scene===scene).flatMap(r=>['baseline','retained'].map(mode=>({cap:r.cap,mode,aggregate:r.aggregate,floor:r.floor,reads:r[mode].reads,bytes:r[mode].bytes,fail:[r.aggregate<aggregateMin,r.floor<floorMin,r[mode].reads>maxReads]})));
 const eligible=candidates.filter(x=>!x.fail.some(Boolean)).sort((a,b)=>a.bytes-b.bytes||a.reads-b.reads||b.floor-a.floor||b.aggregate-a.aggregate||a.cap-b.cap||a.mode.localeCompare(b.mode));
 reviews.push({scene,aggregateMin,floorMin,maxReads,review:eligible[0]??null,excludedByFloor:candidates.filter(x=>!x.fail[0]&&x.fail[1]&&!x.fail[2]).length,execution_authorized:false});
}
console.log(JSON.stringify({status:'PASS',scope:'synthetic-oriented-visible-worlds',node:process.version,fullFrames,matchedFrames,fullPixelPositions:fullFrames*N*N,matchedPixelPositions:matchedFrames*N*N,fullVisible,fullTies,clipped,rows,reviews,productionAdmission:false},null,2));
