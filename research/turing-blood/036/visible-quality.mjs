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
const rows=[];let independentFrames=0,matchedFrames=0;
for(const scene of ['staggered','offset']){
 const {m,data,rects,binding}=await make(scene);
 const full=await stagePartitions(m,m.partitions.map(x=>x.id),async id=>data[id],undefined,m.id);
 const cameras=[initial()];for(const a of actions)cameras.push(move(cameras.at(-1),a));
 const truth=cameras.map(c=>{const d=oracle(rects,c),f=render(full.mesh,c),q=coverage(f,d);assert.equal(q.correct,q.visible,'whole renderer vs independent ray oracle');assert.equal(q.extra,0);independentFrames++;return d;});
 for(const cap of [1,2,4,8]){
  const pair=[createSpatialRuntime(),createSpatialRuntime()],counts=[{reads:0,bytes:0},{reads:0,bytes:0}],policy={maxPartitions:cap,maxStagingBytes:6000000};
  const readers=counts.map(n=>async id=>{n.reads++;n.bytes+=data[id].length;return data[id];});
  let a=await pair[0].openStream(m,readers[0],policy,m.id),b=await pair[1].openStream(m,readers[1],policy,m.id,{binding,budget:150000});
  const quality=[];let peak=0,hits=0;
  for(let i=0;i<cameras.length;i++){
   if(i){a=await pair[0].navigateStreamed(actions[i-1]);b=await pair[1].navigateStreamed(actions[i-1],binding);}
   assert.deepEqual(a.frame,b.frame);assert.deepEqual(a.state.partitions.resident,b.state.partitions.resident);assert.deepEqual(a.state.camera,cameras[i]);matchedFrames++;
   const q=coverage(b.frame,truth[i]);assert.equal(q.extra,0);
   const p=b.state.partitions;assert.ok(p.stagingUpperBound<=6000000);peak=Math.max(peak,p.stagingUpperBound);hits+=p.cacheHits;
   quality.push({...q,bps:Math.floor(10000*q.correct/q.visible)});
  }
  const visible=quality.reduce((s,q)=>s+q.visible,0),correct=quality.reduce((s,q)=>s+q.correct,0),aggregate=Math.floor(10000*correct/visible),floor=Math.min(...quality.map(q=>q.bps));
  rows.push({scene,cap,catalog:m.id,aggregate,floor,visible,correct,quality,baseline:counts[0],retained:counts[1],cacheHits:hits,peakStagingUpperBound:peak});
  if(cap===8){assert.equal(aggregate,10000);assert.equal(floor,10000);}
 }
}
// Review-only three-constraint projection of the Blood policy idea. Compare
// configurations within the same scene, never substitute a different world.
// No RSS or native receipt substitution; no admission.
const reviews=[];for(const scene of ['staggered','offset'])for(const aggregateMin of [3000,6000,9000])for(const floorMin of [0,3000,6000,9000])for(const maxReads of [2,4,8]){
 const candidates=rows.filter(r=>r.scene===scene).flatMap(r=>['baseline','retained'].map(mode=>({scene:r.scene,cap:r.cap,mode,aggregate:r.aggregate,floor:r.floor,reads:r[mode].reads,bytes:r[mode].bytes,fail:[r.aggregate<aggregateMin,r.floor<floorMin,r[mode].reads>maxReads]})));
 const eligible=candidates.filter(x=>!x.fail.some(Boolean)).sort((a,b)=>a.bytes-b.bytes||a.reads-b.reads||b.floor-a.floor||b.aggregate-a.aggregate||a.cap-b.cap||a.scene.localeCompare(b.scene)||a.mode.localeCompare(b.mode));
 const relaxed=candidates.filter(x=>!x.fail[0]&&!x.fail[2]);
 reviews.push({scene,aggregateMin,floorMin,maxReads,review:eligible[0]??null,excludedByFloor:relaxed.filter(x=>x.fail[1]).length,execution_authorized:false});
}
console.log(JSON.stringify({status:'PASS',scope:'new-synthetic-visible-worlds',node:process.version,independentFrames,matchedFrames,independentPixelPositions:independentFrames*N*N,matchedPixelPositions:matchedFrames*N*N,rows,reviews,productionAdmission:false},null,2));
