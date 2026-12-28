import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,plane,sample} from '../depth-large-catalog-authority/fixture.mjs';
import {openCatalogSurface} from './surface.mjs';
import {digest} from '../depth-ingest/format.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r53a-'));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
async function hashes(c){const out=[];for(const d of [c.dir,...c.locators.flatMap(l=>[l.dir,l.checkpointDir])])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
function oracle(points,min,max){
 const out=[];
 for(const [x,y,z] of points){
  if([x,y,z].some((v,i)=>v<min[i]||v>=max[i]))continue;
  for(let d=0;d<6;d++){
   const v=[x,y,z];v[Math.floor(d/2)]+=d%2?1:-1;
   if(!points.some(p=>p[0]===v[0]&&p[1]===v[1]&&p[2]===v[2]))out.push([x,y,z,d]);
  }
 }
 return out.sort(order);
}
test('adjacent occupied voxels suppress both seam faces without adding crop caps',()=>dirs(async root=>{
 const c=await build(root,'seam',null,[[sample(1,127),sample(2,127)],[sample(1,-128)]]),before=await hashes(c),v=await openCatalogSurface(c);
 const q=await v.surface({min:[127,0,1],max:[129,1,2]});
 assert.equal(q.faces.length,10);assert.deepEqual(q.faces,oracle([[127,0,1],[128,0,1]],[127,0,1],[129,1,2]));
 assert.equal(q.metrics.suppressed,2);assert.equal(q.metrics.verifiedPartitions,2);assert.equal(q.metrics.projectedSamples,0);
 const crop=await v.surface({min:[127,0,1],max:[128,1,2]});assert.equal(crop.faces.length,5);assert.ok(!crop.faces.some(f=>f[3]===1));assert.equal(crop.metrics.haloVoxels,2);
 const miss=await v.surface({min:[126,0,1],max:[127,1,2]});assert.deepEqual(miss.faces,[]);assert.equal(miss.metrics.coreVoxels,0);
 assert.deepEqual(await hashes(c),before);
 console.log(JSON.stringify({seamFacesSuppressed:q.metrics.suppressed,exposedFaces:q.faces.length,cropFaces:crop.faces.length}));
}));
test('dense two-tile planes match independent analytic surface across 48 seeded regions',()=>dirs(async root=>{
 const c=await build(root,'planes',null,[[plane(1,96),plane(2,96)],[plane(1,-96),plane(2,-96)]]),v=await openCatalogSurface(c),before=await hashes(c),points=[];
 for(let z=0;z<2;z++)for(let y=-32;y<32;y++)for(let x=64;x<192;x++)points.push([x,y,z]);
 let seed=5301,totalFaces=0,checks=0,suppressed=0;
 const rand=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)%n;};
 for(let i=0;i<48;i++){
  const min=[122+rand(10),rand(60)-30,-1+rand(3)],max=min.map((x,k)=>x+1+rand(k===2?3:5));
  const r=await v.surface({min,max});assert.deepEqual(r.faces,oracle(points,min,max));assert.equal(r.metrics.projectedSamples,0);assert.equal(r.metrics.neighborChecks,r.metrics.coreVoxels*6);assert.equal(r.faces.length+r.metrics.suppressed,r.metrics.neighborChecks);totalFaces+=r.faces.length;checks+=r.metrics.neighborChecks;suppressed+=r.metrics.suppressed;
 }
 await assert.rejects(v.surface({min:[64,-32,0],max:[192,32,2]}),/query capacity/);
 assert.deepEqual(await hashes(c),before);
 console.log(JSON.stringify({regions:48,analyticVoxels:points.length,faces:totalFaces,neighborChecks:checks,suppressed}));
}));
test('bounded outputs, copied bounds and halo-dependent verification fail closed',()=>dirs(async root=>{
 const c=await build(root,'limits',null,[[sample(1,127)],[sample(1,-128)]]),v=await openCatalogSurface(c);
 const min=[127,0,1],max=[129,1,2],p=v.surface({min,max});min[0]=0;max[0]=1;const r=await p;assert.equal(r.faces.length,10);
 r.faces[0][0]=0;assert.equal((await v.surface({min:[127,0,1],max:[129,1,2]})).faces[0][0],127);
 await assert.rejects(v.surface({min:[127,0,1],max:[129,1,2],faceLimit:9}),/surface face capacity/);
 await assert.rejects(v.surface({min:[127,0,1],max:[128,1,2],haloLimit:1}),/query capacity/);
 await assert.rejects(v.surface({min:[0,,0],max:[1,1,1]}),/surface bounds/);
 const l=c.locators[1],h=c.partitions[1].head,file=join(l.checkpointDir,'checkpoint-01-'+h.tag+'.bin'),raw=await readFile(file),bad=Buffer.from(raw);bad[88]^=1;await writeFile(file,bad);
 assert.deepEqual((await v.surface({min:[126,0,1],max:[127,1,2]})).faces,[]);
 await assert.rejects(v.surface({min:[127,0,1],max:[128,1,2]}),/conservation|commitment|checkpoint|observation/);
 await writeFile(file,raw);assert.equal((await v.surface({min:[127,0,1],max:[128,1,2]})).faces.length,5);
 await assert.rejects(openCatalogSurface({...c,expectedHead:{seq:1,tag:'f'.repeat(64)}}),/head mismatch/);
}));
