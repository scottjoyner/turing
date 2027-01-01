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

// Exactly one measured arm per fresh process. Oracle initialization is included
// in the process RSS observation, not in timed runtime or reader counters.
const [sceneArg,capArg,mode]=process.argv.slice(2),scene=Number(sceneArg),cap=Number(capArg);
assert.ok([0,1].includes(scene)&&[1,2,4,8].includes(cap)&&['baseline','retained'].includes(mode));
const {m,data,rects,binding}=await make(layouts[scene],scene);
const cameras=[initial()];for(const a of actions)cameras.push(move(cameras.at(-1),a));
const truth=cameras.map(c=>oracle(rects,c));
const rt=createSpatialRuntime(),policy={maxPartitions:cap,maxStagingBytes:6000000};
let reads=0,bytes=0,decodes=0,newDecodedBytes=0,peakPartial=0,peakStaging=0,peakCache=0,hits=0;
const read=async id=>{assert.ok(data[id]);reads++;bytes+=data[id].byteLength;return data[id];};
const options=mode==='retained'?{binding,budget:150000}:undefined;
const samples=[],start=performance.now();
let r=await rt.openStream(m,read,policy,m.id,options);
for(let i=0;i<cameras.length;i++){
 if(i)r=await rt.navigateStreamed(actions[i-1],mode==='retained'?binding:undefined);
 assert.deepEqual(r.state.camera,cameras[i]);
 const p=r.state.partitions,q=coverage(r.frame,truth[i]);assert.equal(q.extra,0);assert.equal(q.colorWrong,0);
 assert.ok(p.stagingDecodedBytes<=p.stagingUpperBound&&p.stagingUpperBound<=6000000);
 // Accounted staging already includes prior retained geometry. Do not add the cache twice.
 const frameBytes=r.frame.pixels.byteLength+r.frame.depth.byteLength+r.frame.faces.byteLength;
 const cache=p.retainedCacheBytes??0;
 assert.ok(p.retainedDecodedBytes+cache<=6000000);
 const partial=p.stagingDecodedBytes+frameBytes;
 peakPartial=Math.max(peakPartial,partial);peakStaging=Math.max(peakStaging,p.stagingUpperBound);
 peakCache=Math.max(peakCache,cache);decodes+=p.reads;newDecodedBytes+=p.newDecodedBytes;hits+=p.cacheHits??0;
 samples.push({camera:r.state.camera,ids:p.resident,visible:q.visible,correct:q.correct,bps:Math.floor(10000*q.correct/q.visible),reads:p.reads,transport:p.transportReadBytes,newDecodedBytes:p.newDecodedBytes,cacheHits:p.cacheHits??0,cache,staging:p.stagingDecodedBytes,stagingUpperBound:p.stagingUpperBound,frameBytes,partial,pixels:await sha(r.frame.pixels),depth:await sha(new Uint8Array(r.frame.depth.buffer)),faces:await sha(new Uint8Array(r.frame.faces.buffer)),visits:r.frame.visits,clipped:r.frame.clipped});
}
const elapsedMs=performance.now()-start;
const visible=samples.reduce((n,x)=>n+x.visible,0),correct=samples.reduce((n,x)=>n+x.correct,0);
assert.equal(decodes,reads);assert.equal(bytes,samples.reduce((n,x)=>n+x.transport,0));
const aggregate=Math.floor(10000*correct/visible),floor=Math.min(...samples.map(x=>x.bps));
if(cap===8){assert.equal(aggregate,10000);assert.equal(floor,10000);}
console.log(JSON.stringify({schema:'turing.measured-node-arm.v1',scope:'synthetic-oriented-raw-in-memory',scene,cap,mode,catalog:m.id,source:binding.source,frames:samples.length,aggregate,floor,visible,correct,reads,bytes,decodes,newDecodedBytes,peakPartial,peakStaging,peakCache,hits,elapsedMs,rssBytes:process.resourceUsage().maxRSS*1024,node:process.version,samples,sourceAuthenticated:false,executionAuthorized:false}));
