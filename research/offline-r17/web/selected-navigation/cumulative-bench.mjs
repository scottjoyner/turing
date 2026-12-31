// Direct three-arm comparison on independently retained synthetic partition catalogs.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {stagePartitions} from '../../../../web/spatial-partitions.js';
import {render} from './perspective.mjs';
const [basePath,allocationPath,root]=process.argv.slice(2);
if(!basePath||!allocationPath||!root)throw Error('usage: node cumulative-bench.mjs BASE_MODULE ALLOCATION_MODULE CATALOG_ROOT');
const arms=[(await import(pathToFileURL(basePath))).render,(await import(pathToFileURL(allocationPath))).render,render];
const cameras=[];for(const x of [-8,-4,0,4,8])for(const z of [-4,0,4])for(const yaw of [-3,0,3])cameras.push({x,y:0,z,yaw});
const workload=cameras.filter(c=>c.x!==-4&&c.x!==4&&c.z===0);
const orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[1,0,2],[0,2,1]];
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const results=[];
for(const label of ['small','large']){
 const dir=join(root,label),m=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8')),pin=(await readFile(join(dir,'manifest.sha256'),'utf8')).trim();
 const s=await stagePartitions(m,m.partitions.map(p=>p.id),id=>readFile(join(dir,id+'.bin')),undefined,pin),mesh=s.mesh;
 let pixels=0,visits=0,clipped=0;
 for(const c of cameras){const a=arms[0](mesh,c);for(const fn of arms.slice(1)){const b=fn(mesh,c);for(const k of ['pixels','faces','depth'])assert.deepEqual(b[k],a[k]);for(const k of ['visits','clipped','size'])assert.equal(b[k],a[k]);pixels+=a.size*a.size;}visits+=a.visits;clipped+=a.clipped;}
 function run(fn){let checksum=0;const t=performance.now();for(const c of workload){const f=fn(mesh,c);checksum+=f.visits+f.pixels[0];}return {ms:performance.now()-t,checksum};}
 for(const o of orders)for(const i of o)run(arms[i]);
 const samples=[];for(let n=0;n<24;n++){const row=[];for(const i of orders[n%6])row[i]=run(arms[i]);assert.equal(row[0].checksum,row[1].checksum);assert.equal(row[0].checksum,row[2].checksum);samples.push(row.map(x=>x.ms));}
 const medians=arms.map((_,i)=>median(samples.map(s=>s[i]))),ranges=arms.map((_,i)=>[Math.min(...samples.map(s=>s[i])),Math.max(...samples.map(s=>s[i]))]);
 results.push({label,pin,triangles:mesh.triangles.length/3,vertices:mesh.vertices.length/3,decodedBytes:s.metrics.combinedDecodedBytes,cameras:cameras.length,pixelParity:pixels,depthParity:pixels,faceParity:pixels,baselineVisits:visits,baselineClipped:clipped,framesPerArm:workload.length,warmupsPerArm:orders.length,medians,ranges,baselineToLatest:medians[0]/medians[2],allocationToLatest:medians[1]/medians[2],latestWinsVsBase:samples.filter(s=>s[2]<s[0]).length,latestWinsVsAllocation:samples.filter(s=>s[2]<s[1]).length,samples});
}
console.log(JSON.stringify({node:process.version,arms:['original','allocation','projection'],orders,results},null,2));
