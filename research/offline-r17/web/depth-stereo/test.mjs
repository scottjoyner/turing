import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {estimateStereo} from './stereo.mjs';
import {encode,digest,parse} from '../depth-ingest/format.mjs';
import {createWorld} from '../depth-chunks/world.mjs';
const W=64,H=64,N=W*H,config={fx:64,baseline:.125,maxDisparity:12};
function rng(seed){return ()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};}
function pair(d,seed,{noise=0}={}){
 const next=rng(seed),left=Uint8Array.from({length:N},next),right=Uint8Array.from({length:N},next);
 for(let y=0;y<H;y++)for(let x=0;x<W-d;x++){const n=noise?next()%(noise*2+1)-noise:0;right[y*W+x]=Math.max(0,Math.min(255,left[y*W+x+d]+n));}
 return {left,right};
}
function score(r,truth,domain=()=>true){
 let eligible=0,valid=0,bad=0,absolute=0,max=0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=y*W+x;if(!domain(x,y))continue;eligible++;
  if(!r.disparity[i])continue;valid++;const d=truth(x,y),err=Math.abs(r.depth[i]-config.fx*config.baseline/d);
  if(r.disparity[i]!==d)bad++;absolute+=err;max=Math.max(max,err);
 }
 return {eligible,valid,bad,mae:valid?absolute/valid:null,maxError:max};
}
const interior=(x,y)=>x>=14&&x<50&&y>=2&&y<62;
function invariants(r){assert.equal(Object.values(r.reasons).reduce((a,b)=>a+b,0),N);assert.equal(r.reasons.accepted,r.disparity.filter(x=>x>0).length);assert.equal(r.work.absoluteDifferences,r.work.comparisons*25);assert.ok(r.work.comparisons<=2*60*60*24);for(let i=0;i<N;i++)assert.equal(r.disparity[i]===0,r.depth[i]===0);}
test('eight seeded integer disparity holdouts, exact and bounded photometric noise',()=>{
 let eligible=0,valid=0,bad=0,weighted=0,max=0;const cases=[];
 for(const [i,d] of [1,2,3,4,5,7,9,12].entries()){
  const p=pair(d,551001+i*73,{noise:i%2?8:0}),before=p.left.slice(),r=estimateStereo(p.left,p.right,config),s=score(r,()=>d,interior);invariants(r);
  assert.equal(s.bad,0);assert.ok(s.valid>=s.eligible*.95);assert.ok(s.maxError<1e-6);assert.deepEqual(p.left,before);assert.deepEqual(estimateStereo(p.left,p.right,config),r);
  eligible+=s.eligible;valid+=s.valid;bad+=s.bad;weighted+=s.mae*s.valid;max=Math.max(max,s.maxError);cases.push({disparity:d,noise:i%2?8:0,...s});
 }
 console.log(JSON.stringify({holdouts:cases,eligible,valid,bad,mae:weighted/valid,maxError:max}));
});
test('two-depth horizontal regions, boundary uncertainty and an occluded stripe',()=>{
 const p=pair(3,552001),q=pair(8,552002,{noise:5});
 for(let y=32;y<H;y++){p.left.set(q.left.subarray(y*W,(y+1)*W),y*W);p.right.set(q.right.subarray(y*W,(y+1)*W),y*W);}
 const r=estimateStereo(p.left,p.right,config);invariants(r);
 const s=score(r,(x,y)=>y<32?3:8,(x,y)=>interior(x,y)&&(y<=28||y>=35));assert.equal(s.bad,0);assert.ok(s.valid>=s.eligible*.95);
 // Replace right-image rectangle with constant pixels; evaluate only centers
 // whose entire correct-match window lies inside the occluded rectangle.
 for(let y=10;y<24;y++)for(let x=20;x<36;x++)p.right[y*W+x]=0;
 const oc=estimateStereo(p.left,p.right,config);invariants(oc);
 const inside=(x,y)=>x>=25&&x<37&&y>=12&&y<22;
 const blocked=score(oc,()=>3,inside);
 assert.ok(blocked.valid<=blocked.eligible*.05);
 console.log(JSON.stringify({piecewise:s,occluded:blocked,reasons:oc.reasons}));
});
test('flat and periodic ambiguity, invalid inputs and bounded metric depth',()=>{
 const flat=new Uint8Array(N).fill(80),periodic=Uint8Array.from({length:N},(_,i)=>i%4<2?0:255);
 for(const img of [flat,periodic]){const r=estimateStereo(img,img,config);invariants(r);assert.equal(r.reasons.accepted,0);}
 const p=pair(2,553001),r=estimateStereo(p.left,p.right,{...config,fx:4096,baseline:4});assert.equal(r.reasons.accepted,0);assert.ok(r.reasons.range>0);
 for(const opts of [{fx:NaN},{baseline:0},{maxDisparity:25},{maxDisparity:1},{uniqueness:0},{minTexture:0}])assert.throws(()=>estimateStereo(p.left,p.right,{...config,...opts}),/calibration/);
 assert.throws(()=>estimateStereo(p.left.subarray(1),p.right,config),/raster/);
});
test('estimated depth uses the existing binary format and actual WASM projection',async()=>{
 const p=pair(4,554001),r=estimateStereo(p.left,p.right,config);invariants(r);
 const depth=Array.from(r.depth),f={width:64,height:64,seq:1,fx:64,fy:64,cx:31.5,cy:31.5,cell:.125,pose:[1,0,0,0,0,1,0,0,0,0,1,0],depth};
 const bytes=encode(f);assert.equal(bytes.length,16480);assert.deepEqual(parse(bytes),f);
 const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
 const world=await createWorld(moduleBytes,moduleHash),out=await world.append(bytes,await digest(bytes),world.snapshot().head);
 const expected=new Map();let n=0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(depth[y*W+x]){
  assert.equal(r.disparity[y*W+x],4);assert.equal(depth[y*W+x],2);
  const q=[Math.floor((2*x-63)/8),Math.floor((2*y-63)/8),16],k=q.join(',');expected.set(k,(expected.get(k)||0)+1);n++;
 }
 assert.equal(out.result.accepted[0],n);assert.deepEqual(out.result.voxels,[...expected].map(([k,v])=>[...k.split(',').map(Number),v]).sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]));
 console.log(JSON.stringify({wireBytes:bytes.length,accepted:n,voxels:expected.size,projectionParity:true,moduleHash}));
});
