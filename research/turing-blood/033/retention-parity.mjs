// Historical fixture replay, not an admission grant or fresh storage benchmark.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
const root=resolve(process.argv[2]??'.');
const fixtures=[
 {scene:'small',manifest:'d19fcde6afc60acf8c6b8d7c2ce31ecd1df9d544997c99188f8cb7f173068f38',catalog:'02f67a3fd6512b0adb01e4916ca8770b1e4e97710664bf08b8668e0edc06e03f',source:'316eda8922cafa3ded09f66480092e0b1c189e8f8e6a71007c0981d6f2887931',anchor:'b89cf8e24eaafcaa13d36da226ce32f5255bbb24885e4d15d4dd7e0eb3be723a',journal:'8d2b359caefefb1fe964c714916ac7d18b70761ce8c07dc5b3e59df7d0fe7a68'},
 {scene:'large',manifest:'f1262618e4f39d199cfa6256329cb08d10df7498019aabd1b34090a2ff255d67',catalog:'60248f23fdfa8b097ce3e97cc81fdeec3fdcf10588aab6b5d3a09ae2343f3e76',source:'b15a301692d3eac2b3c78a5628694893ed131867b3677e7205d5b847bbb82c5f',anchor:'90cef379accd4b65d6405079d0c6b19854fd569b96c83d17fe40b518ef280905',journal:'971f70e0a3f32a96e53902f99f040dcd1b485e5e3e0bff9cc6e4883e6f34c624'}
];
const kernel=await sha(await readFile(new URL('../../offline-r17/web/selected-browser/artifact.mjs',import.meta.url)));
const actions=['right','reset','right','reset','right','reset','right','reset'];
const result=[];
for(const f of fixtures){
 const path=n=>resolve(root,f.scene,n),raw=await readFile(path('manifest.json'));
 assert.equal(await sha(raw),f.manifest);
 assert.equal(await sha(await readFile(path('anchor1.json'))),f.anchor);
 assert.equal(await sha(await readFile(path('spatial.sgj'))),f.journal);
 const manifest=JSON.parse(raw),data={};assert.equal(manifest.id,f.catalog);
 for(const e of manifest.partitions){const b=await readFile(path(e.id+'.bin'));assert.equal(b.length,e.bytes);assert.equal(await sha(b),e.pin.digest);data[e.id]=b;}
 const binding={catalog:f.catalog,source:f.source,anchorDigest:f.anchor,revision:f.journal,kernel};
 for(const transport of ['raw','gzip']){
  const m=structuredClone(manifest),payload={};
  for(const e of m.partitions){payload[e.id]=transport==='raw'?data[e.id]:gzipSync(data[e.id]);if(transport==='gzip'){assert.ok(payload[e.id].length<e.bytes);e.transport={codec:'gzip',bytes:payload[e.id].length};}}
  const a=createSpatialRuntime(),b=createSpatialRuntime(),policy={maxPartitions:1,maxStagingBytes:6000000};
  const counts=[{reads:0,bytes:0},{reads:0,bytes:0}],read=i=>async id=>{counts[i].reads++;counts[i].bytes+=payload[id].length;return payload[id];};
  let x=await a.openStream(m,read(0),policy,m.id),y=await b.openStream(m,read(1),policy,m.id,{binding,budget:1500000});
  let frames=0,hits=0,peak=0,held=0,decoded=[0,0];
  function compare(){assert.deepEqual(x.frame,y.frame);assert.deepEqual(x.state.partitions.resident,y.state.partitions.resident);assert.equal(x.state.digest,y.state.digest);
   const p=y.state.partitions;assert.ok(p.stagingDecodedBytes<=p.stagingUpperBound&&p.stagingUpperBound<=policy.maxStagingBytes);assert.ok(p.retainedDecodedBytes+p.retainedCacheBytes<=policy.maxStagingBytes);
   frames++;hits+=p.cacheHits;peak=Math.max(peak,p.stagingUpperBound);held=Math.max(held,p.retainedCacheBytes);decoded[0]+=x.state.partitions.newDecodedBytes;decoded[1]+=p.newDecodedBytes;
  }
  compare();for(const action of actions){x=await a.navigateStreamed(action);y=await b.navigateStreamed(action,binding);compare();}
  assert.ok(hits>0&&counts[1].reads<counts[0].reads&&decoded[1]<decoded[0]);
  result.push({scene:f.scene,transport,frames,cacheHits:hits,baseline:counts[0],retained:counts[1],newDecodedBytes:decoded,peakStagingUpperBound:peak,peakRetainedCacheBytes:held});
 }
 assert.equal(await sha(await readFile(path('spatial.sgj'))),f.journal);
}
console.log(JSON.stringify({status:'PASS',scope:'historical-local-fixture-in-memory-transport',node:process.version,profiles:result,frames:result.reduce((n,r)=>n+r.frames,0),positions:result.reduce((n,r)=>n+r.frames*128*128,0),productionAdmission:false},null,2));
