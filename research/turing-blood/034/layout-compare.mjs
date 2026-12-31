import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {decodeMesh} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {render,initial,move} from '../../offline-r17/web/selected-navigation/perspective.mjs';
import {render as reference} from '../../offline-r17/web/selected-navigation/perspective-reference.mjs';
import {stagePartitions,selectResident,prepareSpatialGraphCatalog} from '../../../web/spatial-partitions.js';
import {createBloodShadow} from '../../../web/blood-residency-shadow.js';
const root=process.env.TURING_031_ROOT;assert(root);
const sha=b=>createHash('sha256').update(b).digest('hex'),digest=f=>({pixels:sha(f.pixels),depth:sha(new Uint8Array(f.depth.buffer)),faces:sha(new Uint8Array(f.faces.buffer)),visits:f.visits,clipped:f.clipped});
const byFace=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
function sorted(mesh){
 const {vertices,triangles,faceRows}=mesh;
 const faces=Array.from({length:faceRows.length/4},(_,i)=>({i,row:Array.from(faceRows.subarray(4*i,4*i+4))})).sort((a,b)=>byFace(a.row,b.row));
 const t=new Uint32Array(triangles.length),f=new Int16Array(faceRows.length);
 faces.forEach((v,j)=>{t.set(triangles.subarray(6*v.i,6*v.i+6),6*j);f.set(v.row,4*j);if(j)assert.notDeepEqual(v.row,faces[j-1].row)});
 return {...mesh,triangles:t,faceRows:f};
}
const layouts={};
for(const name of ['xy','xz']){
 const d=join(root,'layouts',name),read=n=>readFile(join(d,n)),m=JSON.parse(await read('manifest.json')),cfg=JSON.parse(await read('fixture-config.json'));
 assert.equal(sha(await read('retrieved.json')),cfg.manifestFileHash);
 assert.equal(sha(await read('oracle.json')),cfg.oracleHash);
 await prepareSpatialGraphCatalog(m,cfg.binding.catalog,cfg.binding.source);
 const full=await decodeMesh(await read('world.bin'),JSON.parse(await read('pin.json')));
 layouts[name]={m,cfg,full,read,points:JSON.parse(await read('occupancy.json')),actions:JSON.parse(await read('oracle.json')).actions};
}
assert.deepEqual(layouts.xy.points,layouts.xz.points);
assert.deepEqual(layouts.xy.actions,layouts.xz.actions);
for(const k of ['vertices','triangles','faceRows'])assert.deepEqual(layouts.xy.full[k],layouts.xz.full[k]);
const wasm=new Uint8Array(await readFile(join(root,'bitmask.wasm'))),shadow=await createBloodShadow(wasm,layouts.xy.cfg.binding.kernel);
const actions=layouts.xy.actions,all=[];
let c=initial();
const coverage=[];
for(let i=0;i<=actions.length;i++){
 if(i)c=move(c,actions[i-1]);
 const full=reference(layouts.xy.full,c);
 const visible=full.faces.reduce((n,v)=>n+(v>=0),0);
 for(const [name,l] of Object.entries(layouts))for(const n of [1,2,4,8]){
  const policy={maxPartitions:n,maxBytes:1500000},ids=selectResident(l.m,c,policy);
  assert.deepEqual(shadow(l.m,c,policy),ids);
  const stage=await stagePartitions(l.m,ids,(id,n)=>l.read(id+'.bin'),undefined,l.m.id);
  const f=render(stage.mesh,c);assert.deepEqual(digest(f),digest(reference(stage.mesh,c)));
  let depthMatches=0,covered=0,falseCoverage=0;
  for(let j=0;j<full.faces.length;j++){
   if(f.faces[j]>=0){covered++;if(full.faces[j]<0)falseCoverage++}
   if(full.faces[j]>=0&&f.faces[j]>=0&&Math.abs(f.depth[j]-full.depth[j])<=1e-12)depthMatches++;
  }
  assert.equal(falseCoverage,0);
  coverage.push({i,name,n,ids,visible,covered,depthMatches,faces:stage.mesh.faceRows.length/4,visits:f.visits,bytes:stage.metrics.encodedBytes});
 }
}
const reverse=process.argv.includes('--reverse');
for(const n of [1,2]){
 const perLayout={};
 for(const name of reverse?['xz','xy']:['xy','xz']){
  const l=layouts[name];let c=initial(),previous,reads=0,bytes=0,stageMs=0,sortMs=0,renderMs=0,peakStage=0,faces=0;const frames=[];
  for(let i=0;i<=actions.length;i++){
   if(i)c=move(c,actions[i-1]);
   // Match the exact full-Y and full-Z union of the nearest one or two X columns.
   // This is an explicit research selection, not the engine's canonical residency policy.
   const cols=l.m.partitions.slice(0,8).map((e,j)=>{const b=e.pin.bounds;return [Math.max(b.min[0]-c.x,0,c.x-b.max[0])**2,j]}).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).slice(0,n).map(x=>x[1]);
   const ids=l.m.partitions.filter((_,j)=>cols.includes(j%8)).map(e=>e.id);
   assert.equal(ids.length,n*4);
   let t=performance.now();previous=await stagePartitions(l.m,ids,async(id,n)=>{const b=await l.read(id+'.bin');assert.equal(b.length,n);reads++;bytes+=n;return b},previous,l.m.id);stageMs+=performance.now()-t;
   peakStage=Math.max(peakStage,previous.metrics.stagingDecodedBytes);
   t=performance.now();const mesh=sorted(previous.mesh);sortMs+=performance.now()-t;
   const rows=Array.from(mesh.faceRows),expected=[];for(let k=0;k<l.full.faceRows.length;k+=4){const row=Array.from(l.full.faceRows.subarray(k,k+4));if(cols.some(j=>{const b=l.m.partitions[j].pin.bounds;return row[0]>=b.min[0]&&row[0]<b.max[0]}))expected.push(...row)}
   assert.deepEqual(rows,expected);
   t=performance.now();const f=render(mesh,c);renderMs+=performance.now()-t;
   const d=digest(f);assert.deepEqual(d,digest(reference(mesh,c)));
   frames.push({i,geometry:sha(JSON.stringify(rows)),...d});faces=Math.max(faces,rows.length/4);
  }
  perLayout[name]=frames;all.push({name,columns:n,regions:n*4,reads,bytes,stageMs,sortMs,renderMs,peakStage,peakFaces:faces,frames});
 }
 assert.deepEqual(perLayout.xy,perLayout.xz);
}
const out={status:'PASS',reverse,canonicalFrames:coverage.length,matchedFrames:all.length*(actions.length+1),coverage,matched:all,scope:'same decoded world, distinct catalog receipts; explicit matched column union, canonical face order for differential rendering; no native observation claim for explicit selection'};
await writeFile(join(root,reverse?'layout-reverse.json':'layout-first.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify({status:out.status,canonical:out.canonicalFrames,matched:out.matchedFrames,rows:all.map(({frames,...a})=>a)}));
