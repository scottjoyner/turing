import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,plane,sample} from '../depth-large-catalog-authority/fixture.mjs';
import {openCatalogMesh} from './mesh.mjs';
import {openCatalogSurface} from '../depth-catalog-geometry/surface.mjs';
import {digest} from '../depth-ingest/format.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r53b-'));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
const rows=(a,n)=>Array.from({length:a.length/n},(_,i)=>Array.from(a.subarray(i*n,i*n+n)));
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
async function hashes(c){const out=[];for(const d of [c.dir,...c.locators.flatMap(l=>[l.dir,l.checkpointDir])])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
function validate(m,expected){
 assert.deepEqual(rows(m.faceRows,4),expected);const verts=rows(m.vertices,3),tris=rows(m.triangles,3);
 assert.equal(new Set(verts.map(v=>v.join(','))).size,verts.length);assert.equal(tris.length,expected.length*2);
 const used=new Set();
 for(let i=0;i<expected.length;i++){
  const [x,y,z,d]=expected[i],base=[x,y,z],axis=Math.floor(d/2),side=d%2,a=tris[2*i],b=tris[2*i+1];
  assert.equal(a[0],b[0]);assert.equal(a[2],b[1]);assert.equal(new Set([...a,...b]).size,4);
  for(const tri of [a,b]){
   for(const n of tri){assert.ok(n<verts.length);used.add(n);}
   const [p,q,r]=tri.map(n=>verts[n]);for(const v of [p,q,r])for(let k=0;k<3;k++)assert.ok(k===axis?v[k]===base[k]+side:v[k]===base[k]||v[k]===base[k]+1);
   const u=q.map((v,k)=>v-p[k]),w=r.map((v,k)=>v-p[k]),normal=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];
   const want=[0,0,0];want[axis]=side?1:-1;assert.deepEqual(normal,want);
  }
 }
 assert.equal(used.size,verts.length);assert.equal(m.metrics.payloadBytes,m.vertices.byteLength+m.triangles.byteLength+m.faceRows.byteLength);
 assert.equal(m.metrics.faces,expected.length);assert.equal(m.metrics.vertices,verts.length);assert.equal(m.metrics.triangles,tris.length);
}
test('two-tile cropped dense volume beyond single-query capacity matches analytic union and outward mesh',()=>dirs(async root=>{
 const c=await build(root,'planes',null,[[plane(1,96),plane(2,96)],[plane(1,-96),plane(2,-96)]]),before=await hashes(c),v=await openCatalogMesh(c);
 const q={min:[96,-32,0],max:[160,32,2]},expected=[];
 // The complete fixture occupies x=[64,192), y=[-32,32), z=[0,2).
 // Cropping in x must not generate an artificial cap.
 for(let z=0;z<2;z++)for(let y=-32;y<32;y++)for(let x=96;x<160;x++){
  if(y===-32)expected.push([x,y,z,2]);if(y===31)expected.push([x,y,z,3]);if(z===0)expected.push([x,y,z,4]);if(z===1)expected.push([x,y,z,5]);
 }
 expected.sort(order);
 await assert.rejects((await openCatalogSurface(c)).surface(q),/query capacity/);
 const m=await v.mesh(q);validate(m,expected);assert.equal(m.metrics.tiles,64);assert.equal(m.metrics.coreVoxels,8192);assert.equal(m.metrics.projectedSamples,0);
 assert.equal(m.metrics.neighborChecks,49152);assert.equal(m.metrics.faces+m.metrics.suppressed,m.metrics.neighborChecks);assert.equal(m.metrics.faces,8448);
 assert.ok(m.metrics.vertices<m.metrics.faces*4);
 const again=await v.mesh(q);assert.deepEqual(again,m);assert.deepEqual(await hashes(c),before);
 console.log(JSON.stringify({tiles:m.metrics.tiles,coreVoxels:m.metrics.coreVoxels,faces:m.metrics.faces,triangles:m.metrics.triangles,vertices:m.metrics.vertices,payloadBytes:m.metrics.payloadBytes,partitionVerifications:m.metrics.partitionVerifications,haloRows:m.metrics.haloRows}));
}));
test('signed grid ownership, seam removal, split union and deterministic indexed winding',()=>dirs(async root=>{
 const c=await build(root,'seam',null,[[sample(1,127)],[sample(1,-128)]]),v=await openCatalogMesh(c),s=await openCatalogSurface(c),q={min:[126,-1,0],max:[130,1,2]},m=await v.mesh(q),expected=(await s.surface(q)).faces;
 validate(m,expected);assert.equal(m.metrics.faces,10);assert.equal(m.metrics.vertices,12);assert.equal(m.metrics.triangles,20);
 const left=await v.mesh({min:q.min,max:[128,1,2]}),right=await v.mesh({min:[128,-1,0],max:q.max});
 assert.deepEqual([...rows(left.faceRows,4),...rows(right.faceRows,4)].sort(order),expected);
 assert.equal(m.metrics.tiles,4);assert.equal(m.cell,1);
 const empty=await v.mesh({min:[-8,-8,-8],max:[0,0,0]});validate(empty,[]);assert.equal(empty.metrics.tiles,1);
}));
test('tile, face and vertex limits refuse; copied inputs, detached outputs and exact-head corruption',()=>dirs(async root=>{
 const c=await build(root,'limits',null,[[sample(1,127)],[sample(1,-128)]]),v=await openCatalogMesh(c);
 const min=[127,0,1],max=[129,1,2],p=v.mesh({min,max});min[0]=0;max[0]=1;const m=await p;assert.equal(m.metrics.faces,10);
 m.vertices[0]=0;m.triangles[0]=99;m.faceRows[0]=0;const q={min:[127,0,1],max:[129,1,2]};assert.equal((await v.mesh(q)).faceRows[0],127);
 await assert.rejects(v.mesh({...q,tileLimit:1}),/mesh tile capacity/);await assert.rejects(v.mesh({...q,faceLimit:9}),/mesh face capacity/);await assert.rejects(v.mesh({...q,vertexLimit:11}),/mesh vertex capacity/);
 await assert.rejects(v.mesh({min:[-2176,-2176,-2176],max:[2176,2176,2176]}),/mesh tile capacity/);await assert.rejects(v.mesh({min:[0,,0],max:[1,1,1]}),/mesh bounds/);
 const l=c.locators[1],h=c.partitions[1].head,file=join(l.checkpointDir,'checkpoint-01-'+h.tag+'.bin'),raw=await readFile(file),bad=Buffer.from(raw);bad[88]^=1;await writeFile(file,bad);await assert.rejects(v.mesh({min:[127,0,1],max:[128,1,2]}),/conservation|commitment|checkpoint|observation/);await writeFile(file,raw);
 assert.equal((await v.mesh(q)).metrics.faces,10);
 await assert.rejects(openCatalogMesh({...c,expectedHead:{seq:1,tag:'f'.repeat(64)}}),/head mismatch/);
}));
