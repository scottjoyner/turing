import {decodeMesh} from '../selected-browser/artifact.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {openSelectionAuthority} from '../depth-temporal-selection/authority.mjs';
import {publishLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const bin=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(bin);
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [jk,ck,mk]=await Promise.all([key(155),key(156),key(157)]);
const enc=new TextEncoder(),ser=v=>enc.encode(JSON.stringify(v));
const pts=[[-1,-1,1],[-1,-1,3],[-1,1,1],[-1,1,3],[1,-1,1],[1,-1,3],[1,1,1],[1,1,3]];
async function input(h,seed,shift){
 const next=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};
 const left=Uint8Array.from({length:4096},next),right=Uint8Array.from({length:4096},next);for(let y=0;y<64;y++)for(let x=0;x<60;x++)right[y*64+x]=left[y*64+x+4];
 const manifest=ser({version:'turing/synthetic-temporal-input/v1',sourceClass:'synthetic-rectified',sequence:h.seq+1,parent:h,leftDigest:await digest(left),rightDigest:await digest(right),intrinsics:{fx:64,fy:64,cx:31.5,cy:31.5},baseline:.125,cell:.125,camera:pts,world:pts.map(p=>p.map((v,k)=>v+shift[k]))});
 return {left,right,manifest,manifestDigest:await digest(manifest)};
}
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r55d3-'));try{
 const c={control:{dir:join(root,'a'),key:ck,stream:'r55d3-control'},evidenceDir:join(root,'e'),dir:join(root,'c'),journal:{dir:join(root,'j'),key:jk,stream:'r55d3-frame',moduleBytes:bin,moduleHash}};
 const m={dir:join(root,'m'),key:mk,stream:'r55d3-catalog'},m2={...m,dir:join(root,'m2')};
 for(const d of [c.control.dir,c.evidenceDir,c.dir,c.journal.dir,m.dir,m2.dir])await mkdir(d,{mode:0o700});await fn(c,m,m2);
}finally{await rm(root,{recursive:true,force:true});}}
const op=(c,h=genesis(),initialize=false)=>openSelectionAuthority({...c,minimumSelection:h,initialize});
const bounds={min:[-16,-16,8],max:[16,16,24]};
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
function oracle(points,b){
 const out=[],dirs=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
 for(const k of points){const p=k.split(',').map(Number);if(p.some((v,i)=>v<b.min[i]||v>=b.max[i]))continue;for(let d=0;d<6;d++)if(!points.has(p.map((v,i)=>v+dirs[d][i]).join(',')))out.push([...p,d]);}return out.sort(order);
}
test('selected stereo and pose -> persistent catalog -> exact indexed mesh; repeated queries and full-replay reference',()=>dirs(async(c,m,m2)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();const pts=new Set(),objects=[];
 for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const p=await s.select(await input(f,5510+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;objects.push(p.objectDigest);
  const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x]){
   assert.equal(frame.depth[y*64+x],2);pts.add([Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8].join(','));
  }
 }
 const admitted=await s.publishCatalog(m,h,f),expected=oracle(pts,bounds);
 const j=await createJournal(c.journal),replayStart=performance.now(),r=await j.exportCheckpoint(f),replayMs=performance.now()-replayStart;
 assert.equal(r.state.occupied,pts.size);assert.equal(r.state.stateHash,admitted.stateHash);
 const times=[];let result;
 for(let i=0;i<3;i++){const start=performance.now(),v=await s.mesh(m,h,f,admitted.catalogHead,bounds);times.push(performance.now()-start);
  const rows=Array.from({length:v.faceRows.length/4},(_,k)=>Array.from(v.faceRows.subarray(k*4,k*4+4)));
  assert.deepEqual(rows,expected);assert.equal(v.admission.selectedObjects,3);assert.equal(v.admission.estimatorExecutions,0);assert.equal(v.admission.admissionProjectedSamples,0);assert.equal(v.metrics.projectedSamples,0);assert.equal(v.metrics.triangles,expected.length*2);
  assert.deepEqual(v.selection,h);assert.deepEqual(v.frame,f);assert.equal(v.objectDigest,objects[2]);if(result)assert.deepEqual(v,result);else result=v;
 }
 // Historical source custody checked even when output frame would remain unchanged.
 const path=join(c.evidenceDir,'estimate-'+objects[0]+'.json'),old=await readFile(path),bad=Buffer.from(old);bad[3]^=1;await writeFile(path,bad);
 try{await assert.rejects(s.mesh(m,h,f,admitted.catalogHead,bounds),/selected evidence digest/);}finally{await writeFile(path,old);}
 await assert.rejects(s.mesh(m,h,f,{seq:1,tag:'f'.repeat(64)},bounds));
 const p=await s.select(await input(f,8800,[0,0,0]),h,f);
 await assert.rejects(s.mesh(m,p.intent,f,admitted.catalogHead,bounds),/completed selection/);
 await assert.rejects(s.mesh(m,h,f,admitted.catalogHead,bounds),/stale/);
 const next=await s.commit(p.objectDigest,p.intent);
 await assert.rejects(s.mesh(m,next.completion,next.head,admitted.catalogHead,bounds),/catalog selection mismatch/);
 const n=await s.publishCatalog(m2,next.completion,next.head);assert.equal(n.frame.seq,4);
 console.log(JSON.stringify({observations:r.state.observations,occupied:pts.size,faces:result.metrics.faces,triangles:result.metrics.triangles,vertices:result.metrics.vertices,payloadBytes:result.metrics.payloadBytes,evidenceBytes:result.admission.evidenceBytes,journalBytes:result.admission.journalBytes,tiles:result.metrics.tiles,partitionVerifications:result.metrics.partitionVerifications,projectedSamples:result.metrics.projectedSamples,meshMs:times,replayMs}));
}));
test('genesis, unrelated catalog, aliased directory and missing selected evidence refuse',()=>dirs(async(c,m,m2)=>{
 const g=genesis(),s=await op(c,g,true);await assert.rejects(s.publishCatalog(m,g,g),/completed selection/);
 const p=await s.select(await input(g,5510,[0,0,0]),g,g),r=await s.commit(p.objectDigest,p.intent);
 await assert.rejects(s.publishCatalog({...m,dir:c.evidenceDir},r.completion,r.head),/distinct catalog/);
 const unrelated=await publishLargeCatalog({...m2,cell:.125,partitions:[{id:'temporal',tile:[1,0,0],stream:c.journal.stream,moduleHash,maxChunks:128,head:r.head}],locators:[{id:'temporal',dir:c.journal.dir,checkpointDir:c.dir,key:jk,moduleBytes:bin}]});
 await assert.rejects(s.mesh(m2,r.completion,r.head,unrelated,bounds),/catalog selection mismatch/);
 const path=join(c.evidenceDir,'estimate-'+p.objectDigest+'.json');await rm(path);await assert.rejects(s.publishCatalog(m,r.completion,r.head),/ENOENT/);
}));

test('operation-scoped view reuse: paired exact geometry, admission work, budgets and corruption',()=>dirs(async(c,m)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();const points=new Set(),objects=[];
 for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const p=await s.select(await input(f,7710+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;objects.push(p.objectDigest);
  const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x]){
   assert.equal(frame.depth[y*64+x],2);points.add([Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8].join(','));
  }
 }
 const a=await s.publishCatalog(m,h,f),cases=[
 ['broad',bounds],['single-core',{min:[0,0,16],max:[8,8,24]}],
 ['crop',{min:[-3,-2,16],max:[4,5,18]}],
 ['empty-local',{min:[32,32,32],max:[48,48,40]}],
 ['partition-edge',{min:[120,-8,8],max:[136,8,16]}],
 ['outside',{min:[128,128,128],max:[136,136,136]}]];
 const results=[];
 for(const [name,b] of cases){
  const times={baseline:[],reuse:[]};let baseline,optimized;
  for(let i=0;i<3;i++)for(const strategy of i%2?['reuse','baseline']:['baseline','reuse']){
   const start=performance.now(),v=await s.mesh(m,h,f,a.catalogHead,{...b,strategy});times[strategy].push(performance.now()-start);
   if(strategy==='baseline')baseline=v;else optimized=v;
   assert.deepEqual(Array.from({length:v.faceRows.length/4},(_,k)=>Array.from(v.faceRows.subarray(k*4,k*4+4))),oracle(points,b));
  }
  for(const k of ['vertices','triangles','faceRows','admission','head','selection','frame','stateHash','objectDigest','cell'])assert.deepEqual(optimized[k],baseline[k]);
  assert.deepEqual({...optimized.metrics,partitionVerifications:baseline.metrics.partitionVerifications},baseline.metrics);
  assert.equal(optimized.metrics.partitionVerifications,0);assert.equal(optimized.reuse.admissionRestorations,1);
  results.push({name,faces:baseline.metrics.faces,baselineRestorations:1+baseline.metrics.partitionVerifications,reuseRestorations:1,...times});
 }
 await assert.rejects(s.mesh(m,h,f,a.catalogHead,{...bounds,strategy:'unknown'}),/mesh strategy/);
 for(const b of [{...bounds,tileLimit:1},{...bounds,faceLimit:1},{...bounds,vertexLimit:1}]){
  for(const strategy of ['baseline','reuse'])await assert.rejects(s.mesh(m,h,f,a.catalogHead,{...b,strategy}),/capacity/);
 }
 const pth=join(c.evidenceDir,'estimate-'+objects[0]+'.json'),old=await readFile(pth),bad=Buffer.from(old);bad[3]^=1;await writeFile(pth,bad);
 try{await assert.rejects(s.mesh(m,h,f,a.catalogHead,{...bounds,strategy:'reuse'}),/selected evidence digest/);}finally{await writeFile(pth,old);}
 const cp=join(c.dir,'checkpoint-'+String(f.seq).padStart(2,'0')+'-'+f.tag+'.bin'),raw=await readFile(cp),broken=Buffer.from(raw);broken[88]^=1;await writeFile(cp,broken);
 try{await assert.rejects(s.mesh(m,h,f,a.catalogHead,{...bounds,strategy:'reuse'}));}finally{await writeFile(cp,raw);}
 const p=await s.select(await input(f,9921,[0,0,0]),h,f);
 await assert.rejects(s.mesh(m,p.intent,f,a.catalogHead,{...bounds,strategy:'reuse'}),/completed selection/);
 await assert.rejects(s.mesh(m,h,f,a.catalogHead,{...bounds,strategy:'reuse'}),/stale/);
 console.log(JSON.stringify({pairedCases:results}));
}));

test('R56A portable artifact: actual selected mesh, detached typed parity and refusal controls',()=>dirs(async(c,m)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();
 for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const p=await s.select(await input(f,7710+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
 }
 const a=await s.publishCatalog(m,h,f),mesh=await s.mesh(m,h,f,a.catalogHead,{...bounds,strategy:'baseline'});
 const p=await s.meshArtifact(m,h,f,a.catalogHead,{...bounds,strategy:'reuse'});
 const receipt={selection:h,frame:f,catalog:a.catalogHead,stateHash:a.stateHash,objectDigest:a.objectDigest};
 const pin={digest:p.pin.digest,receipt,bounds:{min:bounds.min,max:bounds.max}};
 assert.deepEqual(p.pin,pin);
 const decoded=await decodeMesh(p.bytes,pin);
 for(const k of ['vertices','triangles','faceRows'])assert.deepEqual(decoded[k],mesh[k]);
 const again=await s.meshArtifact(m,h,f,a.catalogHead,{...bounds,strategy:'baseline'});assert.equal(again.pin.digest,p.pin.digest);assert.deepEqual(again.bytes,p.bytes);
 const bad=p.bytes.slice();bad[bad.length-1]^=1;
 await assert.rejects(decodeMesh(bad,pin),/artifact digest/);
 const rehash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 await assert.rejects(decodeMesh(bad,{...pin,digest:await rehash(bad)}),/face bounds|face order|triangle geometry/);
 await assert.rejects(decodeMesh(p.bytes,{...pin,receipt:{...receipt,objectDigest:'a'.repeat(64)}}),/receipt or header mismatch/);
 const inputBuffer=Buffer.from(p.bytes),pendingDecode=decodeMesh(inputBuffer,pin);inputBuffer.fill(0);assert.deepEqual((await pendingDecode).vertices,mesh.vertices);
 await assert.rejects(decodeMesh(p.bytes.slice(0,-1),{...pin,digest:await rehash(p.bytes.slice(0,-1))}),/length/);
 const pending=await s.select(await input(f,9921,[0,0,0]),h,f);
 await assert.rejects(s.meshArtifact(m,pending.intent,f,a.catalogHead,bounds),/completed selection/);
 await assert.rejects(s.meshArtifact(m,h,f,a.catalogHead,bounds),/stale/);
 // Detached historical artifact remains readable only against its exact old pins.
 assert.deepEqual((await decodeMesh(p.bytes,pin)).faceRows,mesh.faceRows);
 console.log(JSON.stringify({artifactBytes:p.bytes.length,typedBytes:mesh.metrics.payloadBytes,overhead:p.bytes.length-mesh.metrics.payloadBytes,digest:p.pin.digest,faces:mesh.metrics.faces,vertices:mesh.metrics.vertices}));
}));
test('authority-admitted mesh exports exact browser artifact and independent silhouette oracle',()=>dirs(async(c,m)=>{
 const s=await op(c,genesis(),true),g=genesis(),p=await s.select(await input(g,7811,[0,0,0]),g,g),r=await s.commit(p.objectDigest,p.intent);
 const a=await s.publishCatalog(m,r.completion,r.head),b={min:[-16,-16,8],max:[16,16,24]},v=await s.mesh(m,r.completion,r.head,a.catalogHead,{...b,strategy:'reuse'});
 const {packGeometry,parseGeometry}=await import('../depth-browser-artifact/artifact.mjs'),packed=await packGeometry(v),decoded=await parseGeometry(packed.payload,packed.receipt,packed.receiptDigest,v);
 assert.deepEqual(decoded.vertices,v.vertices);assert.deepEqual(decoded.triangles,v.triangles);
 const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-01.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64'))),points=new Set();
 for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x])points.add([Math.floor((2*x-63)/8),Math.floor((2*y-63)/8)].join(','));
 // Independent top-down silhouette at four pixels per lattice cell; actual GPU readback still requires browser.
 const expected=new Uint8Array(128*128);for(let y=0;y<128;y++)for(let x=0;x<128;x++)if(points.has([Math.floor(x/4)-16,Math.floor(y/4)-16].join(',')))expected[y*128+x]=1;
 const fixture={payload:Buffer.from(packed.payload).toString('base64'),receipt:Buffer.from(packed.receipt).toString('base64'),receiptPin:packed.receiptDigest,identity:{selection:v.selection,frame:v.frame,catalog:v.head,stateHash:v.stateHash,objectDigest:v.objectDigest},bounds:b,size:128,expected:Buffer.from(expected).toString('base64')};
 if(process.env.TURING_R56_FIXTURE){const {writeFile}=await import('node:fs/promises');await writeFile(process.env.TURING_R56_FIXTURE,JSON.stringify(fixture),{flag:'wx',mode:0o600});}
 console.log(JSON.stringify({artifactBytes:packed.payload.length,vertices:decoded.vertices.length/3,triangles:decoded.triangles.length/3,expectedLitPixels:expected.reduce((a,b)=>a+b,0),receiptPin:packed.receiptDigest}));
}));
