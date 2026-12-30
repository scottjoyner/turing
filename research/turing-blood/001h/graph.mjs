// Offline, advisory projection. Not a SensorGraph database writer or authority receipt.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
const ids=x=>Array.isArray(x)&&x.length<=8&&x.every(v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(v));
export function projectObservation(envelope,{expectedDigest,expectedModule}){
 assert.ok(digest(expectedDigest)&&digest(expectedModule));assert.ok(exact(envelope,['payload','sha256']));const p=envelope.payload;
 assert.equal(envelope.sha256,expectedDigest);assert.equal(hash(p),expectedDigest);
 assert.ok(exact(p,['schema','authority','dropped','records']));assert.equal(p.schema,'turing.shadow-observations.v1');assert.equal(p.authority,'advisory');assert.ok(uint(p.dropped)&&Array.isArray(p.records)&&p.records.length<=64);
 const nodes=new Map(),edges=[];function node(kind,id,attributes={}){const key=kind+':'+id;nodes.set(key,{id:key,kind,...attributes});return key;}function edge(from,to,kind){edges.push({from,to,kind});}
 const batch=node('observation-batch',expectedDigest,{dropped:p.dropped});let previous=0,committed=0,aborted=0,elapsedUs=0;
 for(const r of p.records){assert.ok(exact(r,['ticket','baseRevision','moduleDigest','manifestVersion','manifestId','externalPin','camera','policy','canonicalIds','candidateIds','comparison','elapsedUs','outcome','committedRevision']));assert.ok(uint(r.ticket)&&r.ticket>previous&&uint(r.baseRevision)&&uint(r.elapsedUs));previous=r.ticket;
  assert.equal(r.moduleDigest,expectedModule);assert.equal(r.manifestVersion,2);assert.ok(digest(r.manifestId));assert.equal(r.externalPin,r.manifestId);
  assert.ok(exact(r.camera,['x','y','z','yaw'])&&Object.values(r.camera).every(Number.isSafeInteger));assert.ok(exact(r.policy,['maxPartitions','maxBytes'])&&Number.isInteger(r.policy.maxPartitions)&&r.policy.maxPartitions>=1&&r.policy.maxPartitions<=8&&Number.isInteger(r.policy.maxBytes)&&r.policy.maxBytes>=12&&r.policy.maxBytes<=1500000);
  assert.ok(ids(r.canonicalIds)&&r.canonicalIds.length>=1&&r.canonicalIds.length<=r.policy.maxPartitions&&new Set(r.canonicalIds).size===r.canonicalIds.length&&r.canonicalIds.every((v,i,a)=>i===0||a[i-1]<v));assert.ok(r.candidateIds===null||ids(r.candidateIds));assert.ok(['match','mismatch','error'].includes(r.comparison));
  if(r.comparison==='match')assert.deepEqual(r.candidateIds,r.canonicalIds);else if(r.comparison==='mismatch')assert.notDeepEqual(r.candidateIds,r.canonicalIds);else assert.equal(r.candidateIds,null);
  if(r.outcome==='committed'){assert.equal(r.committedRevision,r.baseRevision+1);committed++;}else{assert.equal(r.outcome,'aborted');assert.equal(r.committedRevision,null);aborted++;}
  elapsedUs+=r.elapsedUs;assert.ok(Number.isSafeInteger(elapsedUs));const obs=node('shadow-observation',expectedDigest+':'+r.ticket,{record:r});edge(batch,obs,'contains');edge(obs,node('module',r.moduleDigest),'compared-module');edge(obs,node('manifest',r.manifestId),'observed-manifest');
 }
 return {schema:'turing.shadow-graph-projection.v1',project:'turing-research',authority:'advisory',sourceDigest:expectedDigest,nodes:[...nodes.values()],edges,metrics:{committed,aborted,observedElapsedUs:elapsedUs},safe_to_skip:[]};
}
