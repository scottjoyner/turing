// Compare regeneration and native graph retrieval + verified asset reads at the same source.
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,open,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {performance} from 'node:perf_hooks';
import {hostname,arch,cpus} from 'node:os';
import {dirs,op,input,genesis,parse,oracle} from './fixture.mjs';
import {sha} from './artifact.mjs';
import {createSpatialRuntime} from '../../../../web/spatial-runtime.js';
import {prepareSpatialGraphCatalog} from '../../../../web/spatial-partitions.js';
const run=promisify(execFile),[nativeDir,outArg,nasArg,sceneArg]=process.argv.slice(2);
if(!nativeDir||!outArg||!nasArg||!['small','large'].includes(sceneArg))throw Error('native binary directory, fresh local and NAS output, small/large scene required');
const out=resolve(outArg),native=resolve(nativeDir);await mkdir(out,{mode:0o700});const nas=resolve(nasArg);await mkdir(nas,{mode:0o700});const count=4;const large=sceneArg==='large';const bounds=large?{min:[-24,-24,8],max:[24,24,24]}:{min:[-16,-16,8],max:[16,16,24]};
const invoke=async(bin,args)=>(await run(join(native,bin),args,{timeout:10000,maxBuffer:131072})).stdout;
const write=(name,data)=>writeFile(join(out,name),data,{flag:'wx',mode:0o600});
const db=join(out,'spatial.sgj');
async function readAsset(root,id,n){
 const f=await open(join(root,id+'.bin'),'r');
 try{const stat=await f.stat();if(!stat.isFile()||stat.size!==n)throw Error('asset size');const b=Buffer.alloc(n);let at=0;while(at<n){const {bytesRead}=await f.read(b,at,n-at,null);if(!bytesRead)throw Error('asset short read');at+=bytesRead;}return b;}finally{await f.close();}
}
await dirs(async(c,m)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();
 const shifts=large?[-1,0,1].flatMap(x=>[-1,0,1].map(y=>[x,y,0])):[[0,0,0],[.25,0,.125],[0,-.25,.25]];const points=new Set();
 for(const [i,shift] of shifts.entries()){
  const p=await s.select(await input(f,5510+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
  const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x])points.add([Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8].join(','));
 }
 const cat=await s.publishCatalog(m,h,f),ch=cat.catalogHead;
 const xs=[bounds.min[0],0,bounds.max[0]],ys=[bounds.min[1],0,bounds.max[1]],regions=[];
 for(let x=0;x<xs.length-1;x++)for(let y=0;y<ys.length-1;y++)regions.push({id:'r'+x+'_'+y,min:[xs[x],ys[y],8],max:[xs[x+1],ys[y+1],24]});
 const ids=regions.map(r=>r.id);
 const setupStart=performance.now(),batch=await s.meshRegionBatch(m,h,f,ch,regions),generationMs=performance.now()-setupStart;
 const catalog=batch.manifest.id,source=await sha(new TextEncoder().encode('turing/spatial-source/v1\0'+JSON.stringify(batch.manifest.partitions[0].pin.receipt)));
 const storeStart=performance.now(),graph=await prepareSpatialGraphCatalog(batch.manifest,catalog,source);
 await write('manifest.json',graph.bytes);await write('manifest.sha256',catalog+'\n');await write('source.sha256',source+'\n');
 const localStart=performance.now();for(const a of batch.artifacts)await write(a.id+'.bin',a.bytes);const localWriteMs=performance.now()-localStart;
 const graphStart=performance.now();
 await invoke('sensorgraft',['journal-init',db,'turing_spatial','turing_spatial_v1','1']);
 await write('anchor0.json',await invoke('sensorgraft',['journal-anchor',db]));
 const publication=JSON.parse(await invoke('sg_turing_spatial',['publish',db,join(out,'anchor0.json'),join(out,'manifest.json'),catalog,source]));
 assert.equal(publication.reused,false);await write('publication.json',JSON.stringify(publication));await write('anchor1.json',JSON.stringify(publication.native_anchor));
 const graphPublicationMs=performance.now()-graphStart,localSetupMs=performance.now()-storeStart,journalHash=await sha(await readFile(db));
 const nasStart=performance.now();for(const a of batch.artifacts){await copyFile(join(out,a.id+'.bin'),join(nas,a.id+'.bin'));assert.deepEqual(await readFile(join(nas,a.id+'.bin')),Buffer.from(a.bytes));}const nasCopyVerifyMs=performance.now()-nasStart;
 const retrieve=()=>invoke('sg_turing_spatial',['retrieve',db,join(out,'anchor1.json'),catalog,source]);
 const renderBatch=async(manifest,read)=>createSpatialRuntime().loadPartitions(manifest,ids,read,catalog);
 const ref=await renderBatch(batch.manifest,async id=>batch.artifacts.find(a=>a.id===id).bytes);
 const whole=await s.meshArtifact(m,h,f,ch,{...bounds,strategy:'baseline'}),baseline=await createSpatialRuntime().load(whole.bytes,whole.pin);
 assert.deepEqual(ref.frame.pixels,baseline.frame.pixels);
 const {decodeMesh}=await import('./artifact.mjs');const full=await decodeMesh(whole.bytes,whole.pin);assert.deepEqual(Array.from(full.faceRows),oracle(points,bounds).flat());
 const pixelSha=await sha(new Uint8Array(ref.frame.pixels));
 const regen=async()=>{const t=performance.now(),b=await s.meshRegionBatch(m,h,f,ch,regions),result=await renderBatch(b.manifest,async id=>b.artifacts.find(a=>a.id===id).bytes),elapsed=performance.now()-t;assert.deepEqual(b,batch);assert.deepEqual(result.frame.pixels,ref.frame.pixels);return elapsed;};
 const reuse=async root=>{const t=performance.now(),raw=await retrieve(),result=await renderBatch(JSON.parse(raw),(id,n)=>readAsset(root,id,n)),elapsed=performance.now()-t;assert.deepEqual(Buffer.from(raw),Buffer.from(graph.bytes));assert.deepEqual(result.frame.pixels,ref.frame.pixels);return elapsed;};
 // Advisory eviction for our isolated local assets ONLY. No global cache flush.
 // Kernel may ignore advice. Do not label this as verified cold storage.
 const evict=async()=>{await run('python3',['-c','import os,sys;\nfor p in sys.argv[1:]:\n fd=os.open(p,os.O_RDONLY);os.posix_fadvise(fd,0,0,os.POSIX_FADV_DONTNEED);os.close(fd)',...ids.map(id=>join(out,id+'.bin'))],{timeout:10000});};
 const arms={regenerate:regen,localWarm:()=>reuse(out),nasWarm:()=>reuse(nas),localEvictionAdvised:async()=>{await evict();return reuse(out);}};
 const order=Object.keys(arms);
 for(let i=0;i<2;i++)for(const key of order)await arms[key]();
 const samples=[];for(let i=0;i<12;i++){const row={};for(let j=0;j<order.length;j++){const key=order[(i+j)%order.length];row[key]=await arms[key]();}samples.push(row);}
 const summary=Object.fromEntries(order.map(key=>{const v=samples.map(r=>r[key]).sort((a,b)=>a-b);return [key,{medianMs:(v[5]+v[6])/2,minMs:v[0],maxMs:v[11]}];}));
 await assert.rejects(renderBatch(batch.manifest,(id,n)=>readAsset(join(out,'absent'),id,n)),/ENOENT/);
 await assert.rejects(renderBatch(batch.manifest,async(id,n)=>{const v=await readAsset(out,id,n);v[v.length-1]^=1;return v;}),/artifact digest/);
 await assert.rejects(invoke('sg_turing_spatial',['retrieve',db,join(out,'anchor1.json'),catalog,'f'.repeat(64)]));
 await assert.rejects(invoke('sg_turing_spatial',['retrieve',db,join(out,'anchor0.json'),catalog,source]));
 assert.equal(await sha(await readFile(db)),journalHash);
 const report={status:'PASS',schema:'turing.spatial-storage-profile.v2',scope:'synthetic-single-host-local-journal-storage-matrix',host:{name:hostname(),arch:arch(),cpu:cpus()[0]?.model,node:process.version},scene:sceneArg,frames:shifts.length,oracleFaces:full.faceRows.length/4,tiles:batch.work.tiles,catalog,source,regions:count,triangles:ref.state.triangles,pairs:samples,warmupsPerArm:2,pixelComparisons:48*ref.frame.size**2,baselinePixelComparisons:ref.frame.size**2,pixelSha,negativeControls:4,journalUnchanged:true,summary,initialGenerationMs:generationMs,localWriteMs,graphPublicationMs,localSetupMs,nasCopyVerifyMs,combinedSetupMs:localSetupMs+nasCopyVerifyMs,canonicalBytes:batch.work.bytes,nativeJournalBytes:(await readFile(db)).length,productionAdmission:false,eviction:'POSIX_FADV_DONTNEED advisory only; not verified cold; excludes advice process time; local graph journal warm for every reuse arm',nas:'CIFS assets; local native graph journal; no remote compute'};
 await write('report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
});
