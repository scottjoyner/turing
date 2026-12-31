import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {decodeMesh as original,encodeMesh as oldEncode} from '../../offline-r17/web/selected-browser/artifact-reference.mjs';
import {decodeMesh as optimized,encodeMesh as newEncode,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
const fixture=process.env.TURING_026_FIXTURE,outDir=process.env.TURING_026_OUTPUT;if(!fixture||!outDir)throw Error('fixture and output directories required');
const read=n=>readFile(fixture+'/'+n),m=JSON.parse(await read('retrieved.json'));
const cases=await Promise.all([...m.partitions.map(e=>({id:e.id,pin:e.pin})),{id:'world',pin:JSON.parse(await read('pin.json'))}].map(async e=>({...e,bytes:new Uint8Array(await read(e.id+'.bin'))})));
for(const e of cases){
 const a=await original(e.bytes,e.pin),b=await optimized(e.bytes,e.pin);assert.deepEqual(a,b);
 const mesh={vertices:a.vertices,triangles:a.triangles,faceRows:a.faceRows,selection:a.header.receipt.selection,frame:a.header.receipt.frame,head:a.header.receipt.catalog,stateHash:a.header.receipt.stateHash,objectDigest:a.header.receipt.objectDigest,cell:a.header.cell};
 const x=await oldEncode(mesh,e.pin.bounds),y=await newEncode(mesh,e.pin.bounds);assert.deepEqual(x,y);assert.deepEqual(x.bytes,e.bytes);
}
const controls=[];
const base=cases.find(x=>x.id==='world'),n=new DataView(base.bytes.buffer).getUint32(8,true),start=12+n,h=(await original(base.bytes,base.pin)).header;
async function reject(name,bytes,pin){
 let errors=[];for(const fn of [original,optimized]){try{await fn(bytes,pin);errors.push('accepted')}catch(e){errors.push(e.message)}}assert.equal(errors[0],errors[1]);assert.notEqual(errors[0],'accepted');controls.push({name,error:errors[0]});
}
async function mutate(name,edit){const b=base.bytes.slice();edit(new DataView(b.buffer),b);await reject(name,b,{...base.pin,digest:await sha(b)});}
await reject('wrong digest',base.bytes,{...base.pin,digest:'f'.repeat(64)});
await mutate('duplicate vertex',(v,b)=>b.set(b.subarray(start,start+6),start+6));
await mutate('vertex bounds',v=>v.setInt16(start,32767,true));
const triangles=start+h.vertices*6,faces=triangles+h.indices*4;
await mutate('index range',v=>v.setUint32(triangles,h.vertices,true));
await mutate('wrong triangle corner',v=>v.setUint32(triangles,(v.getUint32(triangles,true)+1)%h.vertices,true));
await mutate('face bounds',v=>v.setInt16(faces+6,6,true));
await mutate('face order',(v,b)=>b.set(b.subarray(faces,faces+8),faces+8));
await reject('truncated',base.bytes.slice(0,-1),{...base.pin,digest:await sha(base.bytes.slice(0,-1))});
let sink=0;async function batch(fn){const t=performance.now();for(let j=0;j<4;j++)for(const e of cases){const x=await fn(e.bytes,e.pin);sink+=x.vertices.length+x.triangles.length;}return performance.now()-t;}
for(let j=0;j<2;j++){await batch(original);await batch(optimized);}
const pairs=[];for(let i=0;i<15;i++){let a,b;if(i%2){b=await batch(optimized);a=await batch(original);}else{a=await batch(original);b=await batch(optimized);}pairs.push({a,b,ratio:b/a});}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const out={status:'PASS',cases:cases.length,controls,decodesPerBatch:36,referenceMs:median(pairs.map(x=>x.a)),optimizedMs:median(pairs.map(x=>x.b)),pairedRatio:median(pairs.map(x=>x.ratio)),wins:pairs.filter(x=>x.b<x.a).length,pairs,sink};
await writeFile(outDir+'/decode-results.json',JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify({...out,pairs:undefined}));
