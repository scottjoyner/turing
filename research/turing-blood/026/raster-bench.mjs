import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {stagePartitions,selectResident} from '../../../web/spatial-partitions.js';
import {render as reference,initial,move} from '../../offline-r17/web/selected-navigation/perspective-reference.mjs';
import {render as candidate} from '../../offline-r17/web/selected-navigation/perspective.mjs';
const fixture=process.env.TURING_026_FIXTURE,outDir=process.env.TURING_026_OUTPUT;if(!fixture||!outDir)throw Error('fixture and output directories required');
const read=n=>readFile(fixture+'/'+n),sha=b=>createHash('sha256').update(b).digest('hex');
const m=JSON.parse(await read('retrieved.json')),oracle=JSON.parse(await read('oracle.json')),cfg=JSON.parse(await read('fixture-config.json'));
assert.equal(sha(await read('retrieved.json')),cfg.manifestFileHash);assert.equal(sha(await read('oracle.json')),cfg.oracleHash);
const reader=async(id,n)=>{const b=await read(id+'.bin');assert.equal(b.length,n);return b};
const cases=[],groups=[];
for(const [pi,policy] of oracle.policies.entries()){
 let c=initial(),old;const a=[];
 for(let i=0;i<=oracle.actions.length;i++){
  if(i)c=move(c,oracle.actions[i-1]);
  old=await stagePartitions(m,selectResident(m,c,policy),reader,old,m.id);
  const x={mesh:old.mesh,c,ref:oracle.frames[pi][i]};a.push(x);cases.push(x);
 }
 groups.push(a);
}
function equal(a,b){assert.deepEqual(a.pixels,b.pixels);assert.deepEqual(a.depth,b.depth);assert.deepEqual(a.faces,b.faces);assert.equal(a.visits,b.visits);assert.equal(a.clipped,b.clipped);assert.equal(a.size,b.size);}
for(const x of cases){const a=reference(x.mesh,x.c),b=candidate(x.mesh,x.c);equal(a,b);assert.equal(sha(a.pixels),x.ref.pixels);assert.equal(sha(new Uint8Array(a.depth.buffer)),x.ref.depth);assert.equal(sha(new Uint8Array(a.faces.buffer)),x.ref.faces);}
let seed=0x823b1c;function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;}
let clipped=0,visits=0;
// Extra triangles include near-plane crossings, degenerates, coincident ties and offscreen coordinates.
for(let i=0;i<240;i++){
 const v=new Float32Array(18);for(let j=0;j<18;j+=3){v[j]=Math.round((random()*10-5)*4)/4;v[j+1]=Math.round((random()*10-5)*4)/4;v[j+2]=Math.round((random()*5-1)*4)/4;}
 if(i%4===0)v.set(v.subarray(0,9),9);
 if(i%7===0)v.set(v.subarray(0,3),3);
 const mesh={vertices:v,triangles:new Uint32Array([0,1,2,0,2,1,3,4,5,3,5,4]),faceRows:new Int32Array([0,0,0,i%6,0,0,0,(i+1)%6])};
 const c={x:i%3-1,y:0,z:i%5-2,yaw:i%7-3};const a=reference(mesh,c),b=candidate(mesh,c);equal(a,b);clipped+=a.clipped;visits+=a.visits;
}
const controls=[];
for(const [label,mesh,c] of [['bad camera',cases[0].mesh,{x:9,y:0,z:0,yaw:0}],['geometry budget',{vertices:new Float32Array(65537*3),triangles:new Uint32Array(0),faceRows:new Int32Array(0)},initial()]]){
 let e=[];for(const fn of [reference,candidate])try{fn(mesh,c);throw Error('accepted')}catch(x){e.push(x.message)}assert.equal(e[0],e[1]);assert.notEqual(e[0],'accepted');controls.push({label,error:e[0]});
}
const timings=[];
let sink=0;
function batch(fn,a){const t=performance.now();for(const x of a){const r=fn(x.mesh,x.c);sink+=r.visits+r.pixels[0];}return performance.now()-t;}
for(const a of groups){for(let i=0;i<2;i++){batch(reference,a);batch(candidate,a);}}
for(let round=0;round<9;round++)for(const [pi,a] of groups.entries()){
 let oldMs,newMs;if((round+pi)%2){newMs=batch(candidate,a);oldMs=batch(reference,a);}else{oldMs=batch(reference,a);newMs=batch(candidate,a);}
 timings.push({round,policy:oracle.policies[pi].maxPartitions,oldMs,newMs});
}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const summary=groups.map((a,i)=>{const policy=oracle.policies[i].maxPartitions,r=timings.filter(t=>t.policy===policy);return {policy,frames:a.length,referenceMs:median(r.map(x=>x.oldMs)),candidateMs:median(r.map(x=>x.newMs)),medianPairedRatio:median(r.map(x=>x.newMs/x.oldMs)),wins:r.filter(x=>x.newMs<x.oldMs).length};});
const out={status:'PASS',oracleCases:cases.length,syntheticCases:240,syntheticClipped:clipped,syntheticVisits:visits,controls,summary,timings,sink};
await writeFile(outDir+'/raster-results.json',JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify({...out,timings:undefined},null,2));
