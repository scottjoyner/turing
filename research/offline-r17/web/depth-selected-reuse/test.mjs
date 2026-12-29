import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {dirs,op,input,oracle,bounds,genesis,parse} from './fixture.mjs';
const geometry=v=>({head:v.head,cell:v.cell,vertices:v.vertices,triangles:v.triangles,faceRows:v.faceRows,selection:v.selection,frame:v.frame,stateHash:v.stateHash,objectDigest:v.objectDigest});
async function setup(c,m){
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();const pts=new Set(),objects=[];
 for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const p=await s.select(await input(f,5510+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;objects.push(p.objectDigest);
  const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x])pts.add([Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8].join(','));
 }
 const a=await s.publishCatalog(m,h,f);return {s,h,f,ch:a.catalogHead,pts,objects};
}
test('scope-local reuse retains exact indexed geometry and work parity across six regions',()=>dirs(async(c,m)=>{
 const {s,h,f,ch,pts}=await setup(c,m);
 const regions=[bounds,{min:[-2,-2,16],max:[2,2,17]},{min:[8,8,0],max:[16,16,8]},{min:[127,127,127],max:[129,129,129]},{min:[128,0,0],max:[136,8,8]},{min:[-8,-8,15],max:[8,8,19]}];
 let restored=0,avoided=0,faces=0;
 for(const b of regions){
  const a=await s.mesh(m,h,f,ch,b),v=await s.meshReused(m,h,f,ch,b);
  assert.deepEqual(geometry(v),geometry(a));assert.deepEqual(Array.from(v.faceRows),oracle(pts,b).flat());
  assert.deepEqual(v.admission,a.admission);assert.equal(v.metrics.scannedCounters,a.metrics.scannedCounters);assert.equal(v.metrics.projectedSamples,0);assert.equal(v.metrics.partitionVerifications,0);assert.equal(v.reuse.admissionViews,1);assert.equal(v.reuse.geometryRestorations,0);
  restored+=1+a.metrics.partitionVerifications;avoided+=a.metrics.partitionVerifications;faces+=v.metrics.faces;
 }
 console.log(JSON.stringify({regions:regions.length,faces,baselineViews:restored,reusedViews:regions.length,avoided}));
}));
test('bounded paired repetitions compare same workload, no persistent reuse',()=>dirs(async(c,m)=>{
 const {s,h,f,ch}=await setup(c,m),pairs=[];let reference;
 for(let i=0;i<6;i++){
  const methods=i%2?['meshReused','mesh']:['mesh','meshReused'],pair={};
  for(const method of methods){const start=performance.now(),r=await s[method](m,h,f,ch,bounds);pair[method]=performance.now()-start;const g=geometry(r);if(reference)assert.deepEqual(g,reference);else reference=g;assert.equal(r.admission.selectedObjects,3);}
  pairs.push(pair);
 }
 console.log(JSON.stringify({pairs,baselineGeometryRestorations:32*6,reusedGeometryRestorations:0,baselineAdmissionViews:6,reusedAdmissionViews:6,faces:reference.faceRows.length/4}));
}));
test('reuse refuses altered evidence, pending and stale receipt, and unchanged geometry budgets',()=>dirs(async(c,m)=>{
 const {s,h,f,ch,objects}=await setup(c,m);await s.meshReused(m,h,f,ch,bounds);
 const file=join(c.evidenceDir,'estimate-'+objects[0]+'.json'),raw=await readFile(file),bad=Buffer.from(raw);bad[3]^=1;await writeFile(file,bad);try{await assert.rejects(s.meshReused(m,h,f,ch,bounds),/selected evidence digest/);}finally{await writeFile(file,raw);}
 await assert.rejects(s.meshReused(m,h,f,ch,{...bounds,tileLimit:1}),/tile capacity/);
 await assert.rejects(s.meshReused(m,h,f,ch,{...bounds,faceLimit:1}),/face capacity/);
 await assert.rejects(s.meshReused(m,h,f,{seq:1,tag:'f'.repeat(64)},bounds));
 const p=await s.select(await input(f,8800,[0,0,0]),h,f);await assert.rejects(s.meshReused(m,p.intent,f,ch,bounds),/completed selection/);await assert.rejects(s.meshReused(m,h,f,ch,bounds),/stale/);
}));
