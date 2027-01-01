// Independent analytical visibility for axis-aligned, differently colored voxel faces.
// Synthetic fixture; no admission authority, no actual footage or live RSS bound.
import assert from 'node:assert/strict';
import {encodeMesh,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {initial,move,render} from '../../offline-r17/web/selected-navigation/perspective.mjs';
import {stagePartitions} from '../../../web/spatial-partitions.js';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
const N=128,F=96,near=.25,tag=n=>String(n).repeat(64),enc=new TextEncoder();
const corners=[[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]];
// New holdout layout, fixed before prediction or runtime measurement.
const actions=['right','forward','turn-left','left','back','turn-right','right','forward','reset','left','turn-right','forward','left','turn-left','back','right','reset','forward','turn-left','reset'];
const layouts=[
 [[[-6,-2,2],[1,5,7],1],[[5,-2,3],[1,5,6],0],[[-5,-3,2],[10,1,7],3],[[-5,3,3],[10,1,6],2],[[-5,-2,11],[5,5,1],4],[[0,-2,12],[5,5,1],5],[[-3,-1,5],[2,3,1],4],[[1,-2,8],[3,4,1],5]]
];
async function make(layout,scene){
 const entries=[],data={},rects=[];
 for(const [i,[lo,size,d]] of layout.entries()){
  const hi=lo.map((n,k)=>n+size[k]),axis=Math.floor(d/2),plane=lo[axis]+d%2;
  assert.equal(size[axis],1);
  const id='r'+i,v=[],t=[],f=[],seen=new Map();
  const vertex=p=>{const k=p.join(',');if(!seen.has(k)){seen.set(k,v.length/3);v.push(...p);}return seen.get(k);};
  for(let z=lo[2];z<hi[2];z++)for(let y=lo[1];y<hi[1];y++)for(let x=lo[0];x<hi[0];x++){
   if(((x*17+y*13+z*7+i*3+scene)%5+5)%5===0)continue;
   const cell=[x,y,z],ids=corners[d].map(q=>vertex(cell.map((n,k)=>n+q[k])));
   t.push(...[0,1,2,0,2,3].map(k=>ids[k]));f.push(x,y,z,d);
  }
  const a=await encodeMesh({selection:{seq:2,tag:tag(1)},frame:{seq:1,tag:tag(2)},head:{seq:1,tag:tag(3)},stateHash:tag(4),objectDigest:tag(scene===6?"b":"c"),cell:.125,vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f)},{min:lo,max:hi});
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


import {certifyMetadata,planResources,digest} from '../044/resource-plan.mjs';
import {gzipSync} from 'node:zlib';
const controls=[],results=[],packets=[];let frames=0,parity=0,certReads=0;
for(const scene of [6,7]){
 const layout=structuredClone(layouts[0]);
 if(scene===7){layout[6][0][1]--;layout[6][1][1]++;layout[7][0][2]++;} 
 const {m,data,binding}=await make(layout,scene);
 const cert=await certifyMetadata(m,m.id,binding.source,async id=>{certReads++;return data[id];});
 for(const cap of [1,2,4,8]){
  let baseline=[];
  for(const mode of ['baseline','retained']){
   const plan={schema:'turing.fixed-resource-plan.v1',catalog:m.id,source:binding.source,metadataPin:cert.pin,actions,cap,mode,cacheBudget:mode==='retained'?150000:0,maxStagingBytes:6000000};
   const planPin=await digest(plan),p=await planResources(m,cert.metadata,cert.pin,plan,planPin);
   packets.push({scene,manifest:m,metadata:cert.metadata,metadataPin:cert.pin,plan,planPin,expected:p});assert.equal(p.admission,'HOLD');assert.equal(p.quality,null);assert.equal(p.executionAuthorized,false);
   const rt=createSpatialRuntime();let reads=0,bytes=0;
   const read=async id=>{reads++;bytes+=data[id].length;return data[id];};
   let r=await rt.openStream(m,read,{maxPartitions:cap,maxStagingBytes:6000000},m.id,mode==='retained'?{binding,budget:150000}:undefined);
   for(let i=0;i<p.samples.length;i++){
    if(i)r=await rt.navigateStreamed(actions[i-1],mode==='retained'?binding:undefined);
    const a=p.samples[i],b=r.state.partitions;
    assert.deepEqual(a.camera,r.state.camera);assert.deepEqual(a.ids,b.resident);
    for(const [k,v] of Object.entries({reads:b.reads,transport:b.transportReadBytes,newDecodedBytes:b.newDecodedBytes,cacheHits:b.cacheHits??0,cache:b.retainedCacheBytes??0,staging:b.stagingDecodedBytes,stagingUpperBound:b.stagingUpperBound}))assert.equal(a[k],v,k);
    const h=await sha(r.frame.pixels),d=await sha(new Uint8Array(r.frame.depth.buffer)),f=await sha(new Uint8Array(r.frame.faces.buffer));
    if(mode==='baseline')baseline.push([h,d,f]);else{assert.deepEqual([h,d,f],baseline[i]);parity++;}
    frames++;
   }
   assert.equal(reads,p.reads);assert.equal(bytes,p.bytes);
   results.push({scene,cap,mode,reads,bytes,peakStaging:p.peakStaging,peakUpper:p.peakUpper,frames:p.samples.length,metadataPin:cert.pin,planPin});
   if(scene===6&&cap===1&&mode==='baseline'){
    async function refuse(name,fn,re){await assert.rejects(fn,re);controls.push(name);}
    await refuse('wrong metadata pin',()=>planResources(m,cert.metadata,'f'.repeat(64),plan,planPin),/external plan/);
    await refuse('wrong plan pin',()=>planResources(m,cert.metadata,cert.pin,plan,'f'.repeat(64)),/external plan/);
    const bad=structuredClone(cert.metadata);bad.entries[0].payload++;
    const bp=await digest(bad),pp={...plan,metadataPin:bp};
    await refuse('repinned invalid payload arithmetic',async()=>planResources(m,bad,bp,pp,await digest(pp)),/metadata arithmetic/);
    const missing=structuredClone(cert.metadata);missing.entries.pop();const mp=await digest(missing),qp={...plan,metadataPin:mp};
    await refuse('repinned incomplete metadata',async()=>planResources(m,missing,mp,qp,await digest(qp)),/metadata identity/);
    const badPath={...plan,actions:['unknown']};await refuse('invalid trajectory',async()=>planResources(m,cert.metadata,cert.pin,badPath,await digest(badPath)),/trajectory/);
    const tight={...plan,maxStagingBytes:1};await refuse('tight staging budget',async()=>planResources(m,cert.metadata,cert.pin,tight,await digest(tight)),/staging decoded budget/);
    await refuse('corrupt asset certification',()=>certifyMetadata(m,m.id,binding.source,async id=>{const b=data[id].slice();b[b.length-1]^=1;return b;}),/digest/);
    const gz=structuredClone(m);gz.partitions[0].transport={codec:'gzip',bytes:gzipSync(data[gz.partitions[0].id]).length};
    await refuse('unsupported compressed transport',()=>certifyMetadata(gz,m.id,binding.source,async id=>data[id]),/raw metadata only/);
   }
  }
 }
}
console.log(JSON.stringify({packets,status:'PASS',scope:'two-nonrectangular-synthetic-voxel-worlds',certReads,frames,parity,controls,results,quality:null,executionAuthorized:false,admission:'HOLD'},null,2));
