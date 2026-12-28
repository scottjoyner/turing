import {open,link,unlink,lstat,realpath} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {createStore} from '../depth-large-store/store.mjs';
const DOMAIN='turing/large-spatial-catalog/v1',SHA=/^[0-9a-f]{64}$/,ID=/^[A-Za-z0-9_-]{1,64}$/,MAX=16384,LIMIT=8;
const hash=b=>createHash('sha256').update(b).digest('hex'),enc=new TextEncoder();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function head(h,min=0,max=16){if(!h||!Number.isInteger(h.seq)||h.seq<min||h.seq>max||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&!same({seq:h.seq,tag:h.tag},genesis())))throw Error('catalog head');return {seq:h.seq,tag:h.tag};}
function cell(v){if(!Number.isFinite(v)||v<.125||v>4||Math.fround(v)!==v)throw Error('catalog cell');return v;}
function tile(t){if(!Array.isArray(t)||t.length!==3||[0,1,2].some(i=>!Number.isInteger(t[i])||t[i]< -8||t[i]>8))throw Error('tile coordinate');return [...t];}
function row(p){if(!p||typeof p.id!=='string'||!ID.test(p.id)||typeof p.stream!=='string'||!ID.test(p.stream)||typeof p.moduleHash!=='string'||!SHA.test(p.moduleHash)||!Number.isInteger(p.maxChunks)||p.maxChunks<1||p.maxChunks>128)throw Error('partition contract');return {id:p.id,tile:tile(p.tile),stream:p.stream,moduleHash:p.moduleHash,maxChunks:p.maxChunks,head:head(p.head)};}
function manifest(c,rows){if(!Array.isArray(rows)||!rows.length||rows.length>LIMIT)throw Error('partition budget');const parts=rows.map(row).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);for(const f of [p=>p.id,p=>p.stream,p=>p.tile.join(',')])if(new Set(parts.map(f)).size!==parts.length)throw Error('duplicate partition');return {domain:DOMAIN,cell:cell(c),partitions:parts};}
async function identity(path){const s=await lstat(path,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return {path:await realpath(path),inode:String(s.dev)+':'+String(s.ino)};}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
async function bindings(dir,parts,key,stream,locators){
 if(typeof stream!=='string'||!ID.test(stream)||!key||!Array.isArray(locators)||locators.length!==parts.length)throw Error('catalog bindings');
 const root=await identity(dir),out=new Map(),seen=[root],keys=new Set([key]);
 for(const p of parts){
  const matches=locators.filter(x=>x?.id===p.id);
  if(matches.length!==1||!matches[0].key||keys.has(matches[0].key)||p.stream===stream)throw Error('distinct partition binding');
  const l=matches[0];
  if(!(l.moduleBytes instanceof Uint8Array)||!(l.moduleBytes.buffer instanceof ArrayBuffer)||l.moduleBytes.length<8||l.moduleBytes.length>65536)throw Error('module bytes');
  const moduleBytes=new Uint8Array(l.moduleBytes);
  const d=await identity(l.dir),cp=await identity(l.checkpointDir);
  for(const x of [d,cp]){if(seen.some(y=>y.inode===x.inode||inside(y.path,x.path)||inside(x.path,y.path)))throw Error('distinct directories');seen.push(x);}
  keys.add(l.key);out.set(p.id,{dir:d.path,key:l.key,moduleBytes,checkpointDir:cp.path,identities:[d,cp]});
 }
 return {dir:root.path,locators:out};
}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(dir){const f=await open(join(dir,'catalog.json'),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('catalog size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('catalog size');const raw=b.subarray(0,n).toString('utf8'),v=JSON.parse(raw);if(JSON.stringify(v)!==raw)throw Error('catalog canonical');return v;}finally{await f.close();}}
const payload=m=>enc.encode(JSON.stringify([DOMAIN,hash(JSON.stringify(m))]));
async function recover(p,c,locations){
 const l=locations.get(p.id);for(const d of l.identities)if(!same(await identity(d.path),d))throw Error('partition identity changed');
 const store=await createStore({journal:{dir:l.dir,key:l.key,moduleBytes:l.moduleBytes,stream:p.stream,moduleHash:p.moduleHash,maxChunks:p.maxChunks},dir:l.checkpointDir});
 const v=await store.view(p.head),s=v.snapshot();
 if(s.seq!==p.head.seq||s.cell!==null&&s.cell!==c)throw Error('partition cell mismatch');
 for(const d of l.identities)if(!same(await identity(d.path),d))throw Error('partition identity changed');
 return v;
}
// Immutable catalog snapshots: the operator retains the exact receipt head independently.
// Partition directories are quiescent; catalog publication is not a cross-partition write transaction.
export async function publishLargeCatalog({dir,key,stream,cell:scale,partitions,locators}){const m=manifest(scale,partitions),b=await bindings(dir,m.partitions,key,stream,locators);for(const p of m.partitions)await recover(p,m.cell,b.locators);const record=await seal(key,stream,genesis(),payload(m)),raw=JSON.stringify({manifest:m,record});if(Buffer.byteLength(raw)>MAX)throw Error('catalog size');const tmp=join(b.dir,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}await link(tmp,join(b.dir,'catalog.json'));await sync(b.dir);return head(record,1,1);}finally{if(made)await unlink(tmp);}}
export async function openLargeCatalog({dir,key,stream,expectedHead,locators}){const trusted=head(expectedHead,1,1),root=await identity(dir),raw=await read(root.path);if(!raw||!raw.manifest||!raw.record)throw Error('catalog format');const m=manifest(raw.manifest.cell,raw.manifest.partitions);if(!same(raw,{manifest:m,record:raw.record})||!same(raw.record,{seq:raw.record.seq,prev:raw.record.prev,payload:raw.record.payload,tag:raw.record.tag}))throw Error('catalog canonical');await verifyChain(key,stream,[raw.record],trusted,1);if(raw.record.payload!==Buffer.from(payload(m)).toString('hex'))throw Error('catalog binding');const b=await bindings(root.path,m.partitions,key,stream,locators);await sync(root.path);
 async function summarize(){let frames=0,observations=0,occupiedVoxels=0,occupiedChunks=0,checkpointPayloadBytes=0;const partitions=[];
  for(const p of m.partitions){const v=await recover(p,m.cell,b.locators),s=v.snapshot();frames+=s.seq;observations+=s.observations;occupiedVoxels+=s.occupied;occupiedChunks+=s.chunks;checkpointPayloadBytes+=84+s.chunks*2052;partitions.push({id:p.id,tile:[...p.tile],head:{...p.head},stateHash:s.stateHash,frames:s.seq,observations:s.observations,occupiedVoxels:s.occupied,occupiedChunks:s.chunks});}
  return {head:{...trusted},cell:m.cell,frames,observations,occupiedVoxels,occupiedChunks,checkpointPayloadBytes,partitions};}
 async function query({min,max,limit=4096}){
  const valid=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-2176&&v[i]<=2176);
  if(!valid(min)||!valid(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(limit)||limit<1||limit>4096)throw Error('query bounds');min=[...min];max=[...max];
  const voxels=[];let verifiedPartitions=0,scannedChunks=0,scannedCounters=0,projectedSamples=0;
  for(const p of m.partitions){const offset=p.tile.map(x=>256*x);if(offset.some((x,i)=>max[i]<=x-128||min[i]>=x+128))continue;
   const v=await recover(p,m.cell,b.locators);verifiedPartitions++;
   const q=v.query({min:min.map((x,i)=>Math.max(-128,x-offset[i])),max:max.map((x,i)=>Math.min(128,x-offset[i])),limit});
   scannedChunks+=q.scannedChunks;scannedCounters+=q.scannedCounters;projectedSamples+=v.metrics().projectedSamples;
   for(const row of q.voxels){if(voxels.length===limit)throw Error('query capacity');voxels.push([...row.slice(0,3).map((x,i)=>x+offset[i]),row[3]]);}
  }
  voxels.sort((a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]);return {head:{...trusted},verifiedPartitions,scannedChunks,scannedCounters,projectedSamples,voxels};
 }
 return Object.freeze({manifest:()=>structuredClone(m),summarize,query});
}
