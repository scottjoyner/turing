// Offline context partitioning of independently pinned, bounded observation snapshots.
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {projectObservation} from '../001h/graph.mjs';
const hash=p=>createHash('sha256').update(JSON.stringify(p)).digest('hex');
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
export function partitionEvidence(source,{expectedDigest,expectedModule,allowedManifests}){
 assert.ok(digest(expectedDigest)&&digest(expectedModule));assert.ok(Array.isArray(allowedManifests)&&allowedManifests.length<=64&&allowedManifests.every(digest)&&new Set(allowedManifests).size===allowedManifests.length);
 const e=structuredClone(source);const g=projectObservation(e,{expectedDigest,expectedModule});const p=e.payload;
 const groups=new Map();let ticket=0,revision=0;
 for(const r of p.records){assert.ok(r.ticket>ticket&&r.baseRevision>=revision&&r.baseRevision<Number.MAX_SAFE_INTEGER);ticket=r.ticket;revision=r.outcome==='committed'?r.baseRevision+1:r.baseRevision;assert.ok(allowedManifests.includes(r.manifestId),'unregistered manifest');assert.ok(r.camera.x>=-8&&r.camera.x<=8&&r.camera.y===0&&r.camera.z>=-4&&r.camera.z<=4&&r.camera.yaw>=-3&&r.camera.yaw<=3,'native camera domain');if(!groups.has(r.manifestId))groups.set(r.manifestId,[]);groups.get(r.manifestId).push(r);}
 const subsets=[...groups.keys()].sort().map(manifest=>{const records=groups.get(manifest);const payload={schema:p.schema,authority:p.authority,dropped:0,records};return {manifest,module:expectedModule,sha256:hash(payload),payload};});
 const payload={schema:'turing.shadow-context-partition.v1',authority:'advisory',sourceDigest:expectedDigest,moduleDigest:expectedModule,sourceDropped:p.dropped,retainedCount:p.records.length,subsets,metrics:g.metrics,execution_authorized:false,safe_to_skip:[]};
 return {payload,sha256:hash(payload)};
}
export function reviewPartition(source,partition,opts,expectedPartitionDigest){assert.ok(digest(expectedPartitionDigest));assert.equal(partition.sha256,expectedPartitionDigest);assert.equal(hash(partition.payload),expectedPartitionDigest);const expected=partitionEvidence(source,opts);assert.deepEqual(partition,expected);return expected.payload.metrics;}
