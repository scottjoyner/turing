// Reproducible synthetic producer-to-runtime qualification; no private footage.
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {dirs,op,input,oracle,bounds,genesis,parse} from './fixture.mjs';
import {decodeMesh} from './artifact.mjs';
import {createSpatialRuntime} from '../../../../web/spatial-runtime.js';
export async function qualifyBatch(out){
 return dirs(async(c,m)=>{
  const s=await op(c,genesis(),true);let h=genesis(),f=genesis();const points=new Set();
  for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
   const p=await s.select(await input(f,5510+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
   const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
   for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x])points.add([Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8].join(','));
  }
  const cat=await s.publishCatalog(m,h,f),ch=cat.catalogHead;
  const regions=[{id:'west',min:bounds.min,max:[0,...bounds.max.slice(1)]},{id:'east',min:[0,...bounds.min.slice(1)],max:bounds.max}];
  const batch=await s.meshRegionBatch(m,h,f,ch,regions);
  const again=await s.meshRegionBatch(m,h,f,ch,[...regions].reverse());assert.deepEqual(batch,again);
  const whole=await s.meshArtifact(m,h,f,ch,{...bounds,strategy:'baseline'});
  const rows=[];for(const e of batch.manifest.partitions){
   const data=batch.artifacts.find(a=>a.id===e.id).bytes,v=await decodeMesh(data,e.pin);
   const independent=await s.meshArtifact(m,h,f,ch,{...e.pin.bounds,strategy:'baseline'});
   assert.deepEqual(data,independent.bytes);
   assert.deepEqual(Array.from(v.faceRows),oracle(points,e.pin.bounds).flat());
   for(let i=0;i<v.faceRows.length;i+=4)rows.push(Array.from(v.faceRows.subarray(i,i+4)));
  }
  rows.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3]);
  assert.deepEqual(rows,oracle(points,bounds));assert.deepEqual(rows.flat(),Array.from((await decodeMesh(whole.bytes,whole.pin)).faceRows));
  const runtime=createSpatialRuntime(),reference=createSpatialRuntime(),base=await reference.load(whole.bytes,whole.pin);
  const loaded=await runtime.loadPartitions(batch.manifest,['east','west'],async id=>batch.artifacts.find(a=>a.id===id).bytes,batch.manifest.id);
  assert.deepEqual(loaded.frame.pixels,base.frame.pixels);
  assert.equal(batch.work.admissionRestorations,1);
  await assert.rejects(s.meshRegionBatch(m,h,f,ch,[regions[0],{...regions[0],id:'overlap'}]),/overlapping/);
  await assert.rejects(s.meshRegionBatch(m,h,f,ch,[regions[0],regions[0]]),/region id/);
  await assert.rejects(s.meshRegionBatch(m,h,f,ch,[]),/capacity/);
  await assert.rejects(s.meshRegionBatch(m,h,f,ch,[{id:'big',min:[-128,-128,-128],max:[128,128,128]}]),/tile capacity/);
  await assert.rejects(s.meshRegionBatch(m,h,f,{seq:1,tag:'f'.repeat(64)},regions));
  const pending=await s.select(await input(f,8810,[0,0,0]),h,f);
  await assert.rejects(s.meshRegionBatch(m,h,f,ch,regions),/stale/);
  await assert.rejects(s.meshRegionBatch(m,pending.intent,f,ch,regions),/completed selection/);
  if(out){await mkdir(out);for(const a of batch.artifacts)await writeFile(join(out,a.id+'.bin'),a.bytes);await writeFile(join(out,'manifest.json'),JSON.stringify(batch.manifest));await writeFile(join(out,'manifest.sha256'),batch.manifest.id+'\n');await writeFile(join(out,'world.bin'),whole.bytes);await writeFile(join(out,'pin.json'),JSON.stringify(whole.pin));}
  const report={status:'PASS',work:batch.work,manifestId:batch.manifest.id,fullDigest:whole.pin.digest,negativeControls:7,exactFaces:rows.length,exactPixels:base.frame.size**2};console.log(JSON.stringify(report));return report;
 });
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href)await qualifyBatch(process.argv[2]);
