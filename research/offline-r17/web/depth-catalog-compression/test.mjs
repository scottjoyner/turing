import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,plane,sample} from '../depth-large-catalog-authority/fixture.mjs';
import {openCatalogMesh} from '../depth-catalog-mesh/mesh.mjs';
import {mergeUnitFaces,openCompressedCatalogMesh} from './compress.mjs';
import {digest} from '../depth-ingest/format.mjs';
const rows=(a,n)=>Array.from({length:a.length/n},(_,i)=>Array.from(a.subarray(i*n,i*n+n)));
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r53c-'));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
async function hashes(c){const out=[];for(const d of [c.dir,...c.locators.flatMap(l=>[l.dir,l.checkpointDir])])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
// Independent raster expansion verifies every unit cell and every triangle's area,
// face-plane and outward normal. It does not use the compressor's grouping keys.
function validate(m,expected){
 const rr=rows(m.rectangleRows,6),vv=rows(m.vertices,3),tt=rows(m.triangles,3),actual=[];
 const used=new Set();assert.equal(tt.length,rr.length*2);assert.equal(new Set(vv.map(v=>v.join(','))).size,vv.length);
 for(let i=0;i<rr.length;i++){
  const [x,y,z,d,w,h]=rr[i],p=[x,y,z],a=Math.floor(d/2),u=(a+1)%3,v=(a+2)%3,side=d%2;
  assert.ok(w>=1&&h>=1);assert.ok(d>=0&&d<6);
  for(let j=0;j<h;j++)for(let k=0;k<w;k++){const q=p.slice();q[u]+=k;q[v]+=j;actual.push([...q,d]);}
  const pair=tt.slice(2*i,2*i+2);assert.equal(new Set(pair.flat()).size,4);assert.equal(pair[0][0],pair[1][0]);assert.equal(pair[0][2],pair[1][1]);
  const quad=new Set();
  for(const tri of pair){
   for(const n of tri){assert.ok(n>=0&&n<vv.length);used.add(n);quad.add(vv[n].join(','));}
   const [q,r,s]=tri.map(n=>vv[n]);for(const t of [q,r,s]){assert.equal(t[a],p[a]+side);assert.ok(t[u]===p[u]||t[u]===p[u]+w);assert.ok(t[v]===p[v]||t[v]===p[v]+h);}
   const e=r.map((t,k)=>t-q[k]),f=s.map((t,k)=>t-q[k]),normal=[e[1]*f[2]-e[2]*f[1],e[2]*f[0]-e[0]*f[2],e[0]*f[1]-e[1]*f[0]],want=[0,0,0];want[a]=(side?1:-1)*w*h;assert.deepEqual(normal,want);
  }
  assert.equal(quad.size,4);
 }
 assert.deepEqual(actual.sort(order),expected.slice().sort(order));
 assert.equal(used.size,vv.length);assert.equal(m.metrics.unitFaces,expected.length);assert.equal(m.metrics.payloadBytes,m.rectangleRows.byteLength+m.vertices.byteLength+m.triangles.byteLength);
}
test('actual authenticated two-partition mesh compresses to four exact rectangles',()=>dirs(async root=>{
 const c=await build(root,'planes',null,[[plane(1,96),plane(2,96)],[plane(1,-96),plane(2,-96)]]),before=await hashes(c),q={min:[96,-32,0],max:[160,32,2]},v=await openCompressedCatalogMesh(c),base=await (await openCatalogMesh(c)).mesh(q),m=await v.compress(q);
 validate(m,rows(base.faceRows,4));assert.equal(m.metrics.unitFaces,8448);assert.equal(m.metrics.rectangles,4);assert.equal(m.metrics.triangles,8);assert.equal(m.metrics.vertices,8);assert.equal(m.metrics.payloadBytes,192);assert.equal(m.metrics.baselinePayloadBytes,321816);assert.equal(m.metrics.projectedSamples,0);assert.deepEqual(await v.compress(q),m);assert.deepEqual(await hashes(c),before);
 console.log(JSON.stringify({unitFaces:m.metrics.unitFaces,rectangles:m.metrics.rectangles,triangles:m.metrics.triangles,vertices:m.metrics.vertices,baselineBytes:m.metrics.baselinePayloadBytes,compressedBytes:m.metrics.payloadBytes,partitionVerifications:m.metrics.partitionVerifications}));
}));
test('real two-voxel seam produces six rectangles and no internal or crop faces',()=>dirs(async root=>{
 const c=await build(root,'seam',null,[[sample(1,127)],[sample(1,-128)]]),v=await openCompressedCatalogMesh(c),q={min:[126,-1,0],max:[130,1,2]},base=await (await openCatalogMesh(c)).mesh(q),m=await v.compress(q);validate(m,rows(base.faceRows,4));assert.equal(m.metrics.unitFaces,10);assert.equal(m.metrics.rectangles,6);assert.equal(m.metrics.vertices,8);assert.equal(m.metrics.triangles,12);
 const crop={min:[127,0,1],max:[128,1,2]},b=await (await openCatalogMesh(c)).mesh(crop),n=await v.compress(crop);validate(n,rows(b.faceRows,4));assert.equal(n.metrics.unitFaces,5);
 await assert.rejects(v.compress({...q,rectangleLimit:5}),/rectangle capacity/);await assert.rejects(v.compress({...q,compressedVertexLimit:7}),/vertex capacity/);
}));
test('seeded holes, sparse islands and opposing orientations preserve exact raster coverage',()=>{
 let seed=5303,total=0,rectangles=0,growth=0;const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)%n;};
 for(let run=0;run<48;run++){
  const cells=[];for(let z=-2;z<3;z++)for(let y=-3;y<4;y++)for(let x=-4;x<5;x++)if(rand(5)<2)cells.push([x,y,z]);
  const faces=[];for(const p of cells)for(let d=0;d<6;d++){const q=p.slice();q[Math.floor(d/2)]+=d%2?1:-1;if(!cells.some(x=>x.every((v,i)=>v===q[i])))faces.push([...p,d]);}
  const data=Int16Array.from(faces.flat()),m=mergeUnitFaces(data),reversed=mergeUnitFaces(Int16Array.from(faces.slice().reverse().flat()));validate(m,faces);assert.deepEqual(reversed,m);assert.ok(m.metrics.rectangles<=faces.length);total+=faces.length;rectangles+=m.metrics.rectangles;if(m.metrics.rectangles===faces.length)growth++;
 }
 console.log(JSON.stringify({seededWorlds:48,unitFaces:total,rectangles,noMergeWorlds:growth}));
});
test('bounds, duplicates, empty, maximal endpoint and sparse payload expansion are explicit',()=>{
 const points=[[-2176,-2176,-2176,0],[2175,2175,2175,1],[0,0,0,4],[0,0,0,5]],m=mergeUnitFaces(Int16Array.from(points.flat()));validate(m,points);assert.equal(m.metrics.rectangles,4);
 const one=mergeUnitFaces(Int16Array.of(0,0,0,0));assert.equal(one.metrics.payloadBytes,60);assert.equal(one.metrics.rectangles,1); // unit format would be 56 bytes
 validate(mergeUnitFaces(new Int16Array()),[]);
 assert.throws(()=>mergeUnitFaces(Int16Array.of(0,0,0,0,0,0,0,0)),/duplicate/);assert.throws(()=>mergeUnitFaces(Int16Array.of(2176,0,0,0)),/coordinate/);assert.throws(()=>mergeUnitFaces(Int16Array.of(0,0,0,6)),/coordinate/);assert.throws(()=>mergeUnitFaces(new Int16Array(32769*4)),/input/);assert.throws(()=>mergeUnitFaces(Int16Array.of(0,0,0,0),{vertexLimit:3}),/vertex capacity/);
});
