import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {dirs,op,input,oracle,bounds,genesis,parse} from './fixture-nonplanar.mjs';
import {decodeMesh,sha} from './artifact.mjs';
import {prepareSpatialGraphCatalog} from '../../../../web/spatial-partitions.js';
const out=process.argv[2];assert(out);
await dirs(async(c,m)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();const points=new Set();let depths=new Set(),interior=0;
 const shifts=Array.from({length:16},(_,i)=>[(i%4-1.5)/2,(Math.floor(i/4)-1.5)/2,((i%4+2*Math.floor(i/4))%8)/8]);
 for(const [i,shift] of shifts.entries()){
  const p=await s.select(await input(f,39610+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
  const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x]){const d=frame.depth[y*64+x];depths.add(d);if(y<=28||y>=35){assert.equal(d,y<32?2:1);interior++;}const f=Math.fround;points.add([Math.floor(f(f(f((x-31.5)*d/64)+shift[0])*8)),Math.floor(f(f(f((y-31.5)*d/64)+shift[1])*8)),Math.floor(f(f(d+shift[2])*8))].join(','));}
 }
 assert(depths.has(1)&&depths.has(2)&&interior>0);
 const ch=(await s.publishCatalog(m,h,f)).catalogHead;
 const xs=[-16,-8,-4,-2,0,2,4,8,16],zs=[8,18,20,22,24],regions=[];
 for(let y=0;y<4;y++)for(let x=0;x<8;x++)regions.push({id:'r'+String(y*8+x).padStart(2,'0'),min:[xs[x],-16,zs[y]],max:[xs[x+1],16,zs[y+1]]});
 const partitions=[],artifacts=[],work=[],rows=[];let vertices=0,faces=0;
 for(let i=0;i<32;i+=8){
  const batch=await s.meshRegionBatch(m,h,f,ch,regions.slice(i,i+8));work.push(batch.work);partitions.push(...batch.manifest.partitions);artifacts.push(...batch.artifacts);
  for(const e of batch.manifest.partitions){
   const data=batch.artifacts.find(a=>a.id===e.id).bytes,v=await decodeMesh(data,e.pin),independent=await s.meshArtifact(m,h,f,ch,{...e.pin.bounds,strategy:'baseline'});
   assert.deepEqual(data,independent.bytes);assert.deepEqual(Array.from(v.faceRows),oracle(points,e.pin.bounds).flat());
   vertices+=v.vertices.length/3;faces+=v.faceRows.length/4;
   for(let j=0;j<v.faceRows.length;j+=4)rows.push(Array.from(v.faceRows.subarray(j,j+4)));
  }
 }
 rows.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3]);
 const whole=await s.meshArtifact(m,h,f,ch,{...bounds,strategy:'baseline'});
 assert.deepEqual(rows,oracle(points,bounds));assert.deepEqual(rows.flat(),Array.from((await decodeMesh(whole.bytes,whole.pin)).faceRows));
 const raw={version:2,partitions},id=await sha(new TextEncoder().encode(JSON.stringify(raw))),manifest={version:2,id,partitions};
 const source=await sha(new TextEncoder().encode('turing/spatial-source/v1\0'+JSON.stringify(partitions[0].pin.receipt)));
 const verified=await prepareSpatialGraphCatalog(manifest,id,source);
 await mkdir(out);for(const a of artifacts)await writeFile(join(out,a.id+'.bin'),a.bytes);await writeFile(join(out,'manifest.json'),verified.bytes);
 await writeFile(join(out,'manifest.sha256'),id+'\n');await writeFile(join(out,'source.sha256'),source+'\n');
 await writeFile(join(out,'world.bin'),whole.bytes);await writeFile(join(out,'pin.json'),JSON.stringify(whole.pin));
 await writeFile(join(out,'occupancy.json'),JSON.stringify([...points].sort()));
 await assert.rejects(s.meshRegionBatch(m,h,f,ch,regions),/region batch capacity/);
 const report={status:'PASS',depths:[...depths].sort(),interior,frames:16,regions:32,producerBatches:4,work,occupied:points.size,faces,vertices,triangles:faces*2,bytes:partitions.reduce((n,e)=>n+e.bytes,0),wholeBytes:whole.bytes.length,catalog:id,source,independentRegions:32};
 await writeFile(join(out,'generation.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
});
