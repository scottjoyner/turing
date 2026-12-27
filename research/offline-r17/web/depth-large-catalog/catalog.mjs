import {open,lstat,realpath,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {openFencedStore,sealPartitionVector,reducePartitions} from '../depth-large-fence/fence.mjs';
const DOMAIN='turing/large-catalog/v1', SHA=/^[a-f0-9]{64}$/, ID=/^[A-Za-z0-9_-]{1,64}$/, MAX=16384, LIMIT=8;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b),same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function head(h,max){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>max||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&!same(h,genesis())))throw Error('catalog token');return {seq:h.seq,tag:h.tag};}
function tile(t){if(!Array.isArray(t)||t.length!==3||![0,1,2].every(i=>Number.isInteger(t[i])&&t[i]>=-8&&t[i]<=8))throw Error('tile coordinate');return [...t];}
function row(p){if(!p||typeof p.id!=='string'||!ID.test(p.id)||typeof p.stream!=='string'||!ID.test(p.stream)||typeof p.controlStream!=='string'||!ID.test(p.controlStream)||p.stream===p.controlStream||typeof p.moduleHash!=='string'||!SHA.test(p.moduleHash)||!Number.isInteger(p.maxChunks)||p.maxChunks<1||p.maxChunks>128)throw Error('partition contract');const generation=head(p.generation,32);if(!generation.seq)throw Error('uninitialized generation');return {id:p.id,tile:tile(p.tile),stream:p.stream,controlStream:p.controlStream,moduleHash:p.moduleHash,maxChunks:p.maxChunks,head:head(p.head,16),generation};}
function manifest(cell,parts){if(!Number.isFinite(cell)||cell<.125||cell>4||Math.fround(cell)!==cell||!Array.isArray(parts)||!parts.length||parts.length>LIMIT)throw Error('catalog bounds');const partitions=parts.map(row).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);if(new Set(partitions.map(p=>p.id)).size!==partitions.length||new Set(partitions.map(p=>p.tile.join(','))).size!==partitions.length||new Set(partitions.flatMap(p=>[p.stream,p.controlStream])).size!==2*partitions.length)throw Error('duplicate partition');return {domain:DOMAIN,cell,partitions};}
async function identity(p){const s=await lstat(p,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return [await realpath(p),String(s.dev),String(s.ino)];}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
const payload=m=>new TextEncoder().encode(JSON.stringify([DOMAIN,digest(m)]));
async function read(dir){const f=await open(join(dir,'catalog.json'),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('catalog size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('catalog size');const raw=b.subarray(0,n).toString('utf8'),v=JSON.parse(raw);if(JSON.stringify(v)!==raw)throw Error('catalog canonical');return v;}finally{await f.close();}}
async function capture(dir,key,stream,m,locators,reductionBudget=null){
 if(!key||typeof stream!=='string'||!ID.test(stream)||!Array.isArray(locators)||locators.length!==m.partitions.length)throw Error('catalog bindings');
 const root=await identity(dir),seen=[root],keys=new Set([key]),views=[];let cacheBytes=0,buildCounterReads=0;
 // The supplied vector is exact, not "latest"; no simultaneous cross-tile lock.
 for(const p of m.partitions){
  const matches=locators.filter(l=>l?.id===p.id);if(matches.length!==1)throw Error('partition locator');
  const l=matches[0],j=l.journal,c=l.control;
  if(!j||!c||j.stream!==p.stream||c.stream!==p.controlStream||j.moduleHash!==p.moduleHash||(j.maxChunks??128)!==p.maxChunks||[p.stream,p.controlStream].includes(stream)||!j.key||!c.key||j.key===c.key||keys.has(j.key)||keys.has(c.key))throw Error('distinct partition binding');
  keys.add(j.key);keys.add(c.key);
  for(const path of [j.dir,l.checkpointDir,c.dir]){const d=await identity(path);if(seen.some(s=>inside(s[0],d[0])||inside(d[0],s[0])||equal(s.slice(1),d.slice(1))))throw Error('distinct directories');seen.push(d);}
  const f=await openFencedStore({journal:j,checkpointDir:l.checkpointDir,control:c,minimumHead:p.head,minimumGeneration:p.generation});
  const v=await f.view(),s=v.snapshot();if(!same(v.head(),p.head)||!same(f.generation(),p.generation)||(s.seq>0&&s.cell!==m.cell))throw Error('partition state mismatch');
  let reduction=null;
  if(reductionBudget!==null){
   reduction=await f.openReductionView(p.head,p.generation,{maxCacheBytes:Math.min(1009236,reductionBudget-cacheBytes)});
   const r=reduction.summary();
   if(!same(r.head,p.head)||!same(r.generation,p.generation)||!equal(r.state,s))throw Error('partition reduction binding');
   cacheBytes+=r.cacheBytes;buildCounterReads+=r.buildCounterReads;
  }
  views.push({partition:p,view:v,state:s,reduction,handle:f});
 }
 return {dir:root[0],views,cacheBytes,buildCounterReads};
}
function copyLocators(locators){if(!Array.isArray(locators)||locators.length>LIMIT)throw Error('catalog locators');return locators.map(l=>{if(!(l?.journal?.moduleBytes instanceof Uint8Array)||!(l.journal.moduleBytes.buffer instanceof ArrayBuffer)||l.journal.moduleBytes.length<8||l.journal.moduleBytes.length>65536)throw Error('module bytes');return {id:l.id,journal:{...l.journal,moduleBytes:new Uint8Array(l.journal.moduleBytes)},control:{...l.control},checkpointDir:l.checkpointDir};});}
export async function publishCatalog({dir,key,stream,cell,partitions,locators}){
 const m=manifest(cell,partitions),ls=copyLocators(locators),b=await capture(dir,key,stream,m,ls);
 const record=await seal(key,stream,genesis(),payload(m)),raw=JSON.stringify({manifest:m,record});if(Buffer.byteLength(raw)>MAX)throw Error('catalog size');
 const temp=join(b.dir,'.pending-'+randomUUID());let made=false;try{const f=await open(temp,'wx',0o600);made=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}await link(temp,join(b.dir,'catalog.json'));await sync(b.dir);return head(record,1);}finally{if(made)await unlink(temp);}
}
export async function openCatalog({dir,key,stream,expectedHead,locators,reductionBudget=null}){
 if(reductionBudget!==null&&(!Number.isInteger(reductionBudget)||reductionBudget<0||reductionBudget>LIMIT*1009236))throw Error('catalog cache budget');
 const trusted=head(expectedHead,1),ls=copyLocators(locators);if(trusted.seq!==1)throw Error('catalog token');const root=await identity(dir),raw=await read(root[0]),m=manifest(raw?.manifest?.cell,raw?.manifest?.partitions);
 if(!equal(raw,{manifest:m,record:raw.record})||!equal(raw.record,{seq:raw.record.seq,prev:raw.record.prev,payload:raw.record.payload,tag:raw.record.tag}))throw Error('catalog canonical');
 await verifyChain(key,stream,[raw.record],trusted,1);if(raw.record.payload!==Buffer.from(payload(m)).toString('hex'))throw Error('catalog binding');
 const b=await capture(root[0],key,stream,m,ls,reductionBudget);await sync(root[0]);
 function summarize(){const partitions=b.views.map(({partition:p,state:s})=>({id:p.id,tile:[...p.tile],head:{...p.head},generation:{...p.generation},frames:s.seq,observations:s.observations,occupied:s.occupied,chunks:s.chunks}));return {head:{...trusted},cell:m.cell,frames:partitions.reduce((n,p)=>n+p.frames,0),observations:partitions.reduce((n,p)=>n+p.observations,0),occupied:partitions.reduce((n,p)=>n+p.occupied,0),chunks:partitions.reduce((n,p)=>n+p.chunks,0),partitions};}
 function query({min,max,limit=4096}){const valid=a=>Array.isArray(a)&&a.length===3&&[0,1,2].every(i=>Number.isInteger(a[i])&&a[i]>=-2176&&a[i]<=2176);if(!valid(min)||!valid(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(limit)||limit<1||limit>4096)throw Error('query bounds');const voxels=[];let intersectingPartitions=0,scannedCounters=0;
  for(const {partition:p,view} of b.views){const o=p.tile.map(x=>256*x),lo=min.map((x,i)=>Math.max(-128,x-o[i])),hi=max.map((x,i)=>Math.min(128,x-o[i]));if(lo.some((x,i)=>x>=hi[i]))continue;intersectingPartitions++;const q=view.query({min:lo,max:hi,limit});if(voxels.length+q.voxels.length>limit)throw Error('query capacity');scannedCounters+=q.scannedCounters;for(const v of q.voxels)voxels.push([...v.slice(0,3).map((x,i)=>x+o[i]),v[3]]);}
  voxels.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]);return {head:{...trusted},voxels,intersectingPartitions,scannedCounters};
 }
 function reduce({min,max,maxReads=524288}={}){
  if(reductionBudget===null)throw Error('catalog reduction not enabled');
  const valid=a=>Array.isArray(a)&&a.length===3&&[0,1,2].every(i=>Number.isInteger(a[i])&&a[i]>=-2176&&a[i]<=2176);
  if(!valid(min)||!valid(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(maxReads)||maxReads<1||maxReads>524288)throw Error('reduction bounds');
  let occupied=0,observations=0,intersectingPartitions=0,prefixReads=0,rawCounterReads=0,chunkHeaders=0;
  for(const {partition:p,reduction:r} of b.views){
   const o=p.tile.map(x=>256*x),lo=min.map((x,i)=>Math.max(-128,x-o[i])),hi=max.map((x,i)=>Math.min(128,x-o[i]));
   if(lo.some((x,i)=>x>=hi[i]))continue;
   const remaining=maxReads-prefixReads-rawCounterReads;
   // A zero remaining budget can still admit an empty tile intersection.
   const q=r.reduce({min:lo,max:hi,maxReads:Math.max(1,Math.min(65536,remaining))});
   prefixReads+=q.metrics.prefixReads;rawCounterReads+=q.metrics.rawCounterReads;
   if(prefixReads+rawCounterReads>maxReads)throw Error('catalog read budget');
   occupied+=q.occupied;observations+=q.observations;chunkHeaders+=q.metrics.chunkHeaders;intersectingPartitions++;
  }
  return {head:{...trusted},occupied,observations,metrics:{intersectingPartitions,chunkHeaders,prefixReads,rawCounterReads,cacheBytes:b.cacheBytes,buildCounterReads:b.buildCounterReads,materializedVoxelRows:0}};
 }
 // The original authenticated disk receipt stays authoritative. The derived
 // vector uses the same exact partition heads/generations under a distinct domain.
 // All cooperative partition locks are held by reducePartitions until completion.
 async function reduceCurrent(region){
  const q=structuredClone(region),vector=await sealPartitionVector({key,stream,cell:m.cell,partitions:m.partitions});
  const result=await reducePartitions({key,stream,vector,expectedHead:vector.head,bindings:b.views.map(x=>({id:x.partition.id,handle:x.handle})),region:q});
  if(result.receipts.some((r,i)=>r.id!==b.views[i].partition.id||r.stateHash!==b.views[i].state.stateHash))throw Error('catalog state binding');
  return {...result,vectorHead:result.catalogHead,catalogHead:{...trusted}};
 }
 return Object.freeze({manifest:()=>structuredClone(m),summarize,query,reduceCurrent,...(reductionBudget===null?{}:{reduce})});
}
