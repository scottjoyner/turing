// Compare regeneration and native graph retrieval + verified asset reads at the same source.
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,open} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {performance} from 'node:perf_hooks';
import {dirs,op,input,bounds,genesis} from './fixture.mjs';
import {sha} from './artifact.mjs';
import {createSpatialRuntime} from '../../../../web/spatial-runtime.js';
import {prepareSpatialGraphCatalog} from '../../../../web/spatial-partitions.js';
const run=promisify(execFile),[nativeDir,outArg]=process.argv.slice(2);
if(!nativeDir||!outArg)throw Error('native binary directory and fresh output required');
const out=resolve(outArg),native=resolve(nativeDir);await mkdir(out,{mode:0o700});
const invoke=async(bin,args)=>(await run(join(native,bin),args,{timeout:10000,maxBuffer:131072})).stdout;
const write=(name,data)=>writeFile(join(out,name),data,{flag:'wx',mode:0o600});
const db=join(out,'spatial.sgj');
async function readAsset(id,n){
 const f=await open(join(out,id+'.bin'),'r');
 try{const stat=await f.stat();if(!stat.isFile()||stat.size!==n)throw Error('asset size');const b=Buffer.alloc(n);let at=0;while(at<n){const {bytesRead}=await f.read(b,at,n-at,null);if(!bytesRead)throw Error('asset short read');at+=bytesRead;}return b;}finally{await f.close();}
}
await dirs(async(c,m)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();
 for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const p=await s.select(await input(f,5510+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
 }
 const cat=await s.publishCatalog(m,h,f),ch=cat.catalogHead,regions=[{id:'west',min:bounds.min,max:[0,...bounds.max.slice(1)]},{id:'east',min:[0,...bounds.min.slice(1)],max:bounds.max}];
 const setupStart=performance.now(),batch=await s.meshRegionBatch(m,h,f,ch,regions),generationMs=performance.now()-setupStart;
 const catalog=batch.manifest.id,source=await sha(new TextEncoder().encode('turing/spatial-source/v1\0'+JSON.stringify(batch.manifest.partitions[0].pin.receipt)));
 const storeStart=performance.now(),graph=await prepareSpatialGraphCatalog(batch.manifest,catalog,source);
 await write('manifest.json',graph.bytes);await write('manifest.sha256',catalog+'\n');await write('source.sha256',source+'\n');
 for(const a of batch.artifacts)await write(a.id+'.bin',a.bytes);
 await invoke('sensorgraft',['journal-init',db,'turing_spatial','turing_spatial_v1','1']);
 await write('anchor0.json',await invoke('sensorgraft',['journal-anchor',db]));
 const publication=JSON.parse(await invoke('sg_turing_spatial',['publish',db,join(out,'anchor0.json'),join(out,'manifest.json'),catalog,source]));
 assert.equal(publication.reused,false);await write('publication.json',JSON.stringify(publication));await write('anchor1.json',JSON.stringify(publication.native_anchor));
 const storeMs=performance.now()-storeStart,journalHash=await sha(await readFile(db));
 const retrieve=()=>invoke('sg_turing_spatial',['retrieve',db,join(out,'anchor1.json'),catalog,source]);
 const renderBatch=async(manifest,read)=>createSpatialRuntime().loadPartitions(manifest,['east','west'],read,catalog);
 const ref=await renderBatch(batch.manifest,async id=>batch.artifacts.find(a=>a.id===id).bytes);
 const regen=async()=>{const t=performance.now(),b=await s.meshRegionBatch(m,h,f,ch,regions),result=await renderBatch(b.manifest,async id=>b.artifacts.find(a=>a.id===id).bytes),elapsed=performance.now()-t;assert.deepEqual(b,batch);assert.deepEqual(result.frame.pixels,ref.frame.pixels);return elapsed;};
 const reuse=async()=>{const t=performance.now(),raw=await retrieve(),result=await renderBatch(JSON.parse(raw),readAsset),elapsed=performance.now()-t;assert.deepEqual(Buffer.from(raw),Buffer.from(graph.bytes));assert.deepEqual(result.frame.pixels,ref.frame.pixels);return elapsed;};
 for(let i=0;i<2;i++){await regen();await reuse();}
 const samples=[];for(let i=0;i<11;i++){let a,b;if(i%2){b=await reuse();a=await regen();}else{a=await regen();b=await reuse();}samples.push({regenerateMs:a,reuseMs:b});}
 const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const a=samples.map(x=>x.regenerateMs),b=samples.map(x=>x.reuseMs),am=median(a),bm=median(b);
 await assert.rejects(renderBatch(batch.manifest,async()=>{throw Error('asset missing');}),/asset missing/);
 await assert.rejects(renderBatch(batch.manifest,async(id,n)=>{const v=await readAsset(id,n);v[v.length-1]^=1;return v;}),/artifact digest/);
 await assert.rejects(invoke('sg_turing_spatial',['retrieve',db,join(out,'anchor1.json'),catalog,'f'.repeat(64)]));
 await assert.rejects(invoke('sg_turing_spatial',['retrieve',db,join(out,'anchor0.json'),catalog,source]));
 assert.equal(await sha(await readFile(db)),journalHash);
 const report={status:'PASS',scope:'synthetic-local-warm-filesystem',catalog,source,regions:2,triangles:ref.state.triangles,pairs:samples,warmupsPerArm:2,pixelComparisons:22*ref.frame.size**2,negativeControls:4,journalUnchanged:true,regenerationMedianMs:am,reuseMedianMs:bm,regenerationRangeMs:[Math.min(...a),Math.max(...a)],reuseRangeMs:[Math.min(...b),Math.max(...b)],speedup:am/bm,initialGenerationMs:generationMs,publicationAndAssetWriteMs:storeMs,canonicalBytes:batch.work.bytes,nativeJournalBytes:(await readFile(db)).length,productionAdmission:false};
 await write('report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
});
