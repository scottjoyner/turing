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
// Exactly one measured arm per fresh process. Oracle initialization is included
// in the process RSS observation, not in timed runtime or reader counters.
const [sceneArg,capArg,mode]=process.argv.slice(2),scene=Number(sceneArg),cap=Number(capArg);
assert.ok([2,3].includes(scene)&&[1,2,4,8].includes(cap)&&['baseline','retained'].includes(mode));
const {m,data,rects,binding}=await make(scene===2?"staggered":"offset");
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
 const p=r.state.partitions,q=coverage(r.frame,truth[i]);assert.equal(q.extra,0);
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
console.log(JSON.stringify({schema:'turing.measured-node-arm.v1',scope:'synthetic-front-raw-in-memory',scene,cap,mode,catalog:m.id,source:binding.source,frames:samples.length,aggregate,floor,visible,correct,reads,bytes,decodes,newDecodedBytes,peakPartial,peakStaging,peakCache,hits,elapsedMs,rssBytes:process.resourceUsage().maxRSS*1024,node:process.version,samples,sourceAuthenticated:false,executionAuthorized:false}));
