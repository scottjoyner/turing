// Advisory for exact synthetic rectangular face fixtures and fixed camera paths only.
import {selectResident,prepareSpatialGraphCatalog,LIMITS} from '../../../web/spatial-partitions.js';
import assert from 'node:assert/strict';
export async function preflight({m,binding,rects,cameras,oracle,cap,mode}){
 await prepareSpatialGraphCatalog(m,binding.catalog,binding.source);
 assert.ok(m.partitions.length===rects.length&&cameras.length>0&&cameras.length<=64&&['baseline','retained'].includes(mode));
 const entries=new Map(m.partitions.map((e,i)=>{
  const r=rects[i],axis=r.axis??2,b=e.pin.bounds;
  const dims=b.max.map((x,k)=>x-b.min[k]);assert.equal(dims[axis],1);
  const [u,v]=dims.filter((_,k)=>k!==axis),faces=u*v,vertices=(u+1)*(v+1),payload=6*vertices+32*faces;
  assert.ok(payload<=e.bytes);
  return [e.id,{e,r,payload,faces,vertices}];
 }));
 const sum=(ids,field)=>ids.reduce((n,id)=>n+entries.get(id)[field],0);
 const encoded=ids=>ids.reduce((n,id)=>n+entries.get(id).e.bytes,0);
 let resident=[],cache=[],reads=0,bytes=0,partial=0,upper=0,visible=0,correct=0,floor=10000;
 const samples=[];
 for(const camera of cameras){
  const ids=selectResident(m,camera,{maxPartitions:cap}),same=resident.length===ids.length&&ids.every(id=>resident.includes(id));
  const prior=2*sum(resident,'payload')+sum(cache,'payload'),missing=ids.filter(id=>!resident.includes(id)&&!cache.includes(id));
  const added=sum(missing,'payload'),combined=sum(ids,'payload');
  assert.ok(sum(ids,'vertices')<=LIMITS.vertices&&sum(ids,'faces')<=LIMITS.faces);
  const staging=prior+(same?0:added+combined);
  const bound=prior+(same?0:encoded(missing)+ids.reduce((n,id)=>n+(missing.includes(id)?entries.get(id).e.bytes:entries.get(id).payload),0));
  assert.ok(staging<=bound&&bound<=LIMITS.staging);
  const full=oracle(rects,camera),sub=oracle(ids.map(id=>entries.get(id).r),camera),fd=full.depth??full,sd=sub.depth??sub;
  let v=0,c=0;for(let i=0;i<fd.length;i++)if(fd[i]>0){
   v++;if(sd[i]>0&&Math.abs(fd[i]-sd[i])<1e-10&&(!full.mask||(full.mask[i]&sub.mask[i])!==0))c++;
  }
  assert.ok(v>0);const bps=Math.floor(c*10000/v);visible+=v;correct+=c;floor=Math.min(floor,bps);
  const hits=ids.filter(id=>cache.includes(id)).length;
  const next=mode==='retained'?[...cache.filter(id=>!ids.includes(id)),...resident.filter(id=>!ids.includes(id))]:[];
  while(sum(next,'payload')>Math.min(150000,LIMITS.staging-2*combined))next.shift();
  cache=next;resident=ids;
  reads+=missing.length;bytes+=encoded(missing);partial=Math.max(partial,staging+262144);upper=Math.max(upper,bound+262144);
  samples.push({ids,visible:v,correct:c,bps,reads:missing.length,transport:encoded(missing),newDecodedBytes:added,cacheHits:hits,cache:sum(cache,'payload'),staging,stagingUpperBound:bound,partial:staging+262144});
 }
 return {cap,mode,catalog:m.id,source:binding.source,frames:cameras.length,aggregate:Math.floor(correct*10000/visible),floor,bytes,decodes:reads,peakPartial:partial,partialUpper:upper,visible,correct,samples,executionAuthorized:false};
}
