import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {dirs,op,input,oracle,bounds,genesis,parse} from './fixture.mjs';
import {exportSelectedMesh} from './export.mjs';
import {decodeMesh,sha} from './artifact.mjs';
const out=process.argv[2];if(!out)throw Error('output directory required');await mkdir(out,{recursive:true});
await dirs(async(c,m)=>{
 const s=await op(c,genesis(),true);let h=genesis(),f=genesis();const points=new Set();
 for(const [i,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const p=await s.select(await input(f,5510+i,shift),h,f),r=await s.commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
  const raw=JSON.parse(await readFile(join(c.journal.dir,'frame-'+String(f.seq).padStart(2,'0')+'.json'),'utf8')),frame=parse(new Uint8Array(Buffer.from(raw.frame,'base64')));
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(frame.depth[y*64+x]){assert.equal(frame.depth[y*64+x],2);points.add([Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8].join(','));}
 }
 const catalog=await s.publishCatalog(m,h,f),a=await exportSelectedMesh(s,m,h,f,catalog.catalogHead,bounds),v=await decodeMesh(a.bytes,a.pin);
 const baseline=await s.mesh(m,h,f,catalog.catalogHead,bounds);
 assert.deepEqual(v.vertices,baseline.vertices);assert.deepEqual(v.triangles,baseline.triangles);assert.deepEqual(Array.from(v.faceRows),oracle(points,bounds).flat());
 const axes=[[0,1],[0,2],[1,2]],masks=axes.map(([u,w])=>{const width=bounds.max[u]-bounds.min[u],height=bounds.max[w]-bounds.min[w],mask=Array(width*height).fill(0);for(const k of points){const p=k.split(',').map(Number);mask[(p[w]-bounds.min[w])*width+p[u]-bounds.min[u]]=1;}return {u,w,width,height,mask};});
 const bad=a.bytes.slice();bad[bad.length-1]^=1;await assert.rejects(decodeMesh(bad,a.pin),/artifact digest/);
 await assert.rejects(decodeMesh(a.bytes,{...a.pin,receipt:{...a.pin.receipt,objectDigest:'f'.repeat(64)}}),/receipt/);
 const idx=a.bytes.slice(),dv=new DataView(idx.buffer),at=12+dv.getUint32(8,true)+v.vertices.byteLength;dv.setUint32(at,65536,true);await assert.rejects(decodeMesh(idx,{...a.pin,digest:await sha(idx)}),/index range/);
 const truncated=a.bytes.slice(0,-1);await assert.rejects(decodeMesh(truncated,{...a.pin,digest:await sha(truncated)}),/length/);
 const next=await s.select(await input(f,8810,[0,0,0]),h,f);await assert.rejects(exportSelectedMesh(s,m,h,f,catalog.catalogHead,bounds),/stale/);await assert.rejects(exportSelectedMesh(s,m,next.intent,f,catalog.catalogHead,bounds),/completed selection/);
 // Exported bytes are historical, not a claim of current live state.
 await writeFile(join(out,'world.bin'),a.bytes);await writeFile(join(out,'pin.json'),JSON.stringify(a.pin));await writeFile(join(out,'oracle.json'),JSON.stringify({masks,occupied:points.size}));
 console.log(JSON.stringify({status:'PASS',artifactBytes:a.bytes.length,faces:v.header.faces,vertices:v.header.vertices,triangles:v.header.indices/3,occupied:points.size,negativeControls:6,artifactDigest:a.pin.digest,oracleDigest:await sha(new TextEncoder().encode(JSON.stringify({masks,occupied:points.size})))}));
});
