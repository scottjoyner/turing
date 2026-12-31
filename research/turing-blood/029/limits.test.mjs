import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateManifest,selectResident,stagePartitions,prepareSpatialGraphCatalog} from '../../../web/spatial-partitions.js';
import {createBloodShadow} from '../../../web/blood-residency-shadow.js';
const root=process.env.TURING_029_ROOT;assert(root);
const m=JSON.parse(await readFile(root+'/fixture/manifest.json')),cfg=JSON.parse(await readFile(root+'/fixture/fixture-config.json'));
const camera={x:0,y:0,z:0,yaw:0};
test('catalog limit and duplicate bounds',()=>{
 assert.equal(validateManifest(m).partitions.length,32);
 const extra=structuredClone(m);extra.partitions.push({...extra.partitions[0],id:'extra'});
 assert.throws(()=>validateManifest(extra),/manifest/);
 const overlap=structuredClone(m);overlap.partitions[1].pin.bounds=overlap.partitions[0].pin.bounds;
 assert.throws(()=>validateManifest(overlap),/overlapping/);
});
test('residency and byte caps reject without asset reads',async()=>{
 assert.throws(()=>selectResident(m,camera,{maxPartitions:9,maxBytes:1500000}),/policy/);
 assert.throws(()=>selectResident(m,camera,{maxPartitions:8,maxBytes:12}),/budget/);
 let reads=0;
 await assert.rejects(stagePartitions(m,m.partitions.slice(0,9).map(e=>e.id),async()=>{reads++},undefined,m.id),/resident partition budget/);
 assert.equal(reads,0);
});
test('wrong catalog/source pins rejected',async()=>{
 await assert.rejects(prepareSpatialGraphCatalog(m,'f'.repeat(64),cfg.binding.source),/digest/);
 await assert.rejects(prepareSpatialGraphCatalog(m,m.id,'f'.repeat(64)),/source/);
});
test('32 region Blood selector parity across bounded grid',async()=>{
 const shadow=await createBloodShadow(new Uint8Array(await readFile(root+'/bitmask.wasm')),cfg.binding.kernel);
 for(let x=-8;x<=8;x++)for(let z=-4;z<=4;z++)for(const cap of [1,2,4,8]){
  const c={...camera,x,z},p={maxPartitions:cap,maxBytes:1500000};
  assert.deepEqual(shadow(m,c,p),selectResident(m,c,p));
 }
});
