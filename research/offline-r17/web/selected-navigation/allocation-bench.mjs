// Compare two CPU renderers on the same admitted synthetic mesh. Timings exclude decoding and parity checks.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {decodeMesh} from '../selected-browser/artifact.mjs';
import {render} from './perspective.mjs';
const [referencePath,assetPath,pinPath]=process.argv.slice(2);
if(!referencePath||!assetPath||!pinPath)throw Error('usage: node allocation-bench.mjs REFERENCE_MODULE WORLD_BIN PIN_JSON');
const {render:reference}=await import(pathToFileURL(referencePath));
const mesh=await decodeMesh(new Uint8Array(await readFile(assetPath)),JSON.parse(await readFile(pinPath,'utf8')));
const cameras=[];for(const x of [-8,-4,0,4,8])for(const z of [-4,0,4])for(const yaw of [-3,0,3])cameras.push({x,y:0,z,yaw});
let pixels=0,visits=0,clipped=0;
for(const c of cameras){const a=reference(mesh,c),b=render(mesh,c);for(const k of ['pixels','faces','depth'])assert.deepEqual(b[k],a[k],k+' '+JSON.stringify(c));for(const k of ['visits','clipped','size'])assert.equal(b[k],a[k]);pixels+=a.size*a.size;visits+=a.visits;clipped+=a.clipped;}
const workload=cameras.filter(c=>c.x!==-4&&c.x!==4&&c.z===0);
function run(fn){let checksum=0;const start=performance.now();for(const c of workload){const f=fn(mesh,c);checksum+=f.visits+f.pixels[0];}return {ms:performance.now()-start,checksum};}
for(let i=0;i<4;i++){run(reference);run(render);}
const pairs=[];for(let i=0;i<21;i++){let a,b;if(i%2){b=run(render);a=run(reference);}else{a=run(reference);b=run(render);}assert.equal(a.checksum,b.checksum);pairs.push({referenceMs:a.ms,optimizedMs:b.ms});}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const a=median(pairs.map(p=>p.referenceMs)),b=median(pairs.map(p=>p.optimizedMs));
console.log(JSON.stringify({node:process.version,triangles:mesh.header.indices/3,cameras:cameras.length,pixelParity:pixels,depthParity:pixels,faceParity:pixels,visits,clipped,framesPerArm:workload.length,warmupsPerArm:4,pairs,medianReferenceMs:a,medianOptimizedMs:b,medianRatio:a/b,pairedWins:pairs.filter(p=>p.optimizedMs<p.referenceMs).length},null,2));
