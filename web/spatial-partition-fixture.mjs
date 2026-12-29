import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';
import {decodeMesh,encodeMesh} from '../research/offline-r17/web/selected-browser/artifact.mjs';
const [src,out,mode]=process.argv.slice(2);await mkdir(out);
const pin=JSON.parse(await readFile(join(src,'pin.json'),'utf8')),mesh=await decodeMesh(new Uint8Array(await readFile(join(src,'world.bin'))),pin);
const entries=[];
for(const [id,lo,hi] of [['west',pin.bounds.min[0],0],['east',0,pin.bounds.max[0]]]){
 const bounds={min:[lo,...pin.bounds.min.slice(1)],max:[hi,...pin.bounds.max.slice(1)]};
 const v=[],t=[],f=[],ids=new Map();
 for(let i=0;i<mesh.faceRows.length/4;i++){
  const row=mesh.faceRows.subarray(i*4,i*4+4);if(row[0]<lo||row[0]>=hi)continue;f.push(...row);
  for(const index of mesh.triangles.subarray(i*6,i*6+6)){
   if(!ids.has(index)){ids.set(index,v.length/3);v.push(...mesh.vertices.subarray(index*3,index*3+3));}t.push(ids.get(index));
  }
 }
 const r=pin.receipt,a=await encodeMesh({selection:r.selection,frame:r.frame,head:r.catalog,stateHash:r.stateHash,objectDigest:r.objectDigest,cell:mesh.header.cell,vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f)},bounds);
 const zipped=mode==='gzip'?gzipSync(a.bytes,{level:6}):null;
 const use=zipped&&zipped.length<a.bytes.length;
 await writeFile(join(out,id+(use?'.bin.gz':'.bin')),use?zipped:a.bytes);entries.push({id,bytes:a.bytes.length,pin:a.pin,...(use?{transport:{codec:'gzip',bytes:zipped.length}}:{})});
}
await writeFile(join(out,'manifest.json'),JSON.stringify({version:1,id:pin.digest,partitions:entries}));
