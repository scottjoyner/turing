// Bounded synthetic catalog stress; exact frame/selection and independent array accounting.
import assert from 'node:assert/strict';
import {encodeMesh,sha} from '../../offline-r17/web/selected-browser/artifact.mjs';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
import {gzipSync} from 'node:zlib';
const enc=new TextEncoder(),tag=x=>x.repeat(64);
const entries=[],data=new Map(),sizes=new Map();
for(let j=0;j<4;j++)for(let i=0;i<8;i++){
 const x=-8+2*i,z=2+2*j,id='p'+String(j*8+i).padStart(2,'0');
 const v=[],t=[],f=[];
 // Three disjoint coplanar quads; no shared vertices, deterministic order.
 for(let y=0;y<6;y+=2){const n=v.length/3;v.push(x,y,z,x,y+1,z,x+1,y+1,z,x+1,y,z);t.push(n,n+1,n+2,n,n+2,n+3);f.push(x,y,z,4);}
 const mesh={selection:{seq:2,tag:tag('1')},frame:{seq:1,tag:tag('2')},head:{seq:1,tag:tag('3')},stateHash:tag('4'),objectDigest:tag('5'),cell:.125,vertices:Int16Array.from(v),triangles:Uint32Array.from(t),faceRows:Int16Array.from(f)};
 const a=await encodeMesh(mesh,{min:[x,0,z],max:[x+2,6,z+2]});
 entries.push({id,bytes:a.bytes.length,pin:a.pin});data.set(id,a.bytes);sizes.set(id,mesh.vertices.byteLength+mesh.triangles.byteLength+mesh.faceRows.byteLength);
}
const catalog=await sha(enc.encode(JSON.stringify({version:2,partitions:entries})));
const source=await sha(enc.encode('turing/spatial-source/v1\0'+JSON.stringify(entries[0].pin.receipt)));
const binding={catalog,source,anchorDigest:tag('6'),revision:tag('7'),kernel:tag('8')};
const raw={version:2,id:catalog,partitions:entries},actions=[];
for(let rep=0;rep<2;rep++){actions.push(...Array(8).fill('left'),...Array(16).fill('right'),...Array(2).fill('forward'),...Array(16).fill('left'),...Array(4).fill('back'),...Array(3).fill('turn-right'),'reset');}
const sum=ids=>ids.reduce((n,id)=>n+sizes.get(id),0);
const reports=[];
for(const transport of ['raw','gzip']){
 const m=structuredClone(raw),payload=new Map();
 for(const e of m.partitions){const b=data.get(e.id),p=transport==='gzip'?gzipSync(b):b;payload.set(e.id,p);if(transport==='gzip')e.transport={codec:'gzip',bytes:p.length};}
 for(const resident of [1,2,4,8])for(const capacity of [0,336,1344,1500000]){
  const a=createSpatialRuntime(),b=createSpatialRuntime(),policy={maxPartitions:resident,maxStagingBytes:6000000},count=[0,0],bytes=[0,0];
  const read=k=>async id=>{const p=payload.get(id);count[k]++;bytes[k]+=p.length;return p;};
  let before=[],cache=[],frames=0,hits=0,peak=0,cachePeak=0,newBytes=[0,0];const seen=new Set();
  function verify(x,y){
   assert.deepEqual(x.frame,y.frame);assert.deepEqual(x.state.camera,y.state.camera);assert.equal(x.state.digest,y.state.digest);
   const p=y.state.partitions,ids=p.resident;assert.deepEqual(x.state.partitions.resident,ids);
   const oldCache=cache.slice(),old=before.slice(),want=new Set(ids),hit=ids.filter(id=>oldCache.includes(id)).length;
   const missing=ids.filter(id=>!old.includes(id)&&!oldCache.includes(id));
   const same=frames>0&&ids.length===old.length&&ids.every(id=>old.includes(id));
   const expectedPeak=2*sum(old)+sum(oldCache)+(same?0:sum(missing)+sum(ids));
   const expectedUpper=2*sum(old)+sum(oldCache)+(same?0:ids.reduce((n,id)=>n+(old.includes(id)||oldCache.includes(id)?sizes.get(id):entries.find(e=>e.id===id).bytes),0)+missing.reduce((n,id)=>n+entries.find(e=>e.id===id).bytes,0));
   cache=[...oldCache.filter(id=>!want.has(id)),...old.filter(id=>!want.has(id))];
   while(sum(cache)>Math.min(capacity,6000000-2*sum(ids)))cache.shift();
   assert.equal(p.cacheHits,hit);assert.equal(p.reads,missing.length);assert.equal(p.newDecodedBytes,sum(missing));assert.equal(p.retainedDecodedBytes,2*sum(ids));
   assert.deepEqual(p.retainedCacheIds,cache);assert.equal(p.retainedCacheBytes,sum(cache));
   assert.equal(p.stagingDecodedBytes,expectedPeak);assert.equal(p.stagingUpperBound,expectedUpper);assert.ok(expectedUpper<=6000000);
   assert.equal(p.retainedCacheIds.some(id=>want.has(id)),false);
   before=[...ids];ids.forEach(id=>seen.add(id));frames++;hits+=hit;peak=Math.max(peak,expectedUpper);cachePeak=Math.max(cachePeak,sum(cache));newBytes[0]+=x.state.partitions.newDecodedBytes;newBytes[1]+=p.newDecodedBytes;
  }
  verify(await a.openStream(m,read(0),policy,catalog),await b.openStream(m,read(1),policy,catalog,{binding,budget:capacity}));
  for(const action of actions)verify(await a.navigateStreamed(action),await b.navigateStreamed(action,binding));
  assert.ok(count[1]<=count[0]);if(capacity===0)assert.equal(count[1],count[0]);
  reports.push({transport,resident,capacity,frames,uniqueResidentIds:seen.size,reads:count,transportBytes:bytes,newDecodedBytes:newBytes,cacheHits:hits,peakStagingUpperBound:peak,peakCacheBytes:cachePeak});
 }
}
console.log(JSON.stringify({status:'PASS',scope:'synthetic-32-catalog-multi-resident',node:process.version,catalog,partitions:entries.length,faces:96,actions:actions.length,profiles:reports,frames:reports.reduce((n,r)=>n+r.frames,0),pixelPositions:reports.reduce((n,r)=>n+r.frames*128*128,0),productionAdmission:false},null,2));
