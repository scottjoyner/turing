import {open,opendir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {verifyChain} from '../poc009/chain.mjs';
const SHA=/^[a-f0-9]{64}$/,MAX=24576,LIMIT=16;
const hash=b=>createHash('sha256').update(b).digest('hex');
const name=i=>'frame-'+String(i).padStart(2,'0')+'.json';
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
const coordinate=(p,min,max)=>p.length===3&&p.every(v=>Number.isInteger(v)&&v>=min&&v<max);
async function inventory(dir,budget){
 const entries=[];const d=await opendir(dir);for await(const e of d){if(entries.length>=budget)throw Error('inventory budget');entries.push({name:e.name,regular:e.isFile()});}
 return entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
}
async function read(dir,n){
 const f=await open(join(dir,n),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('file budget');const b=Buffer.alloc(MAX+1);let k=0;while(k<b.length){const r=await f.read(b,k,b.length-k,null);if(!r.bytesRead)break;k+=r.bytesRead;}if(k!==s.size||k>MAX)throw Error('file budget');return b.subarray(0,k);}finally{await f.close();}
}
function json(b){const raw=b.toString('utf8'),v=JSON.parse(raw);if(!Buffer.from(raw).equals(b)||JSON.stringify(v)!==raw)throw Error('noncanonical JSON');return v;}
// Read-only inventory. The caller must quiesce writers for a stable observation.
// A report is never deletion authorization; orphan candidates may be in flight.
export async function auditObjects({dir,key,stream,moduleHash,maxChunks=64,expectedHead,maxEntries=4096}){
 if(typeof dir!=='string'||!dir||typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||typeof moduleHash!=='string'||!SHA.test(moduleHash)||!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>64||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>4096)throw Error('audit contract');
 const h=expectedHead;if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('trusted head');const trusted={seq:h.seq,tag:h.tag};
 const stat=await lstat(dir);if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error('private directory');
 const before=await inventory(dir,maxEntries),frames=before.filter(e=>e.name.startsWith('frame-'));
 if(frames.length!==trusted.seq||frames.some((e,i)=>e.name!==name(i+1)||!e.regular))throw Error('journal length or sequence');
 const entries=[];for(const e of frames){const a=json(await read(dir,e.name));if(!a||!a.record||typeof a.frame!=='string'||a.frame.length>21976)throw Error('frame format');const b=Buffer.from(a.frame,'base64');if(b.length<100||b.length>16480||b.toString('base64')!==a.frame)throw Error('frame bytes');entries.push({record:a.record,frameHash:hash(b)});}
 await verifyChain(key,stream,entries.map(e=>e.record),trusted,LIMIT);
 const live=new Map();let indexReads=0,chunkReads=0;
 async function object(id,type){if(typeof id!=='string'||!SHA.test(id))throw Error('object ID');const previous=live.get(id);if(previous){if(previous.type!==type)throw Error('object type');return previous.value;}const b=await read(dir,'obj-'+id);if(hash(b)!==id)throw Error('object digest');const value=json(b);live.set(id,{type,value,bytes:b.length});return value;}
 for(const [i,e] of entries.entries()){
  const p=JSON.parse(Buffer.from(e.record.payload,'hex').toString('utf8'));
  if(!Array.isArray(p)||p.length!==7||p[0]!=='turing/depth-chunk-journal/v1'||p[1]!==moduleHash||p[2]!==maxChunks||p[3]!==e.frameHash||p[4]!==i+1||typeof p[5]!=='string'||!SHA.test(p[5]))throw Error('manifest binding');
  const idx=await object(p[6],'index');indexReads++;
  if(!Array.isArray(idx)||idx.length!==2||idx[0]!=='turing/chunk-index/v1'||!Array.isArray(idx[1])||idx[1].length>maxChunks)throw Error('index format');
  let prior=null;for(const item of idx[1]){
   if(!Array.isArray(item)||item.length!==4||!coordinate(item.slice(0,3),-16,16)||prior&&order(prior,item)>=0)throw Error('index coordinate');prior=item;
   const c=await object(item[3],'chunk');chunkReads++;
   if(!Array.isArray(c)||c.length!==3||c[0]!=='turing/chunk/v1'||!Array.isArray(c[1])||JSON.stringify(c[1])!==JSON.stringify(item.slice(0,3))||!Array.isArray(c[2])||c[2].length<1||c[2].length>512)throw Error('chunk format');
   let prev=null;for(const v of c[2]){if(!Array.isArray(v)||v.length!==4||!coordinate(v.slice(0,3),-128,128)||!v.slice(0,3).every((x,k)=>Math.floor(x/8)===c[1][k])||!Number.isInteger(v[3])||v[3]<1||v[3]>65536||prev&&order(prev,v)>=0)throw Error('voxel format');prev=v;}
  }
 }
 const after=await inventory(dir,maxEntries);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('inventory changed');
 const candidates=[],unexpected=[];let pendingFiles=0;
 for(const e of after){if(e.name.startsWith('frame-'))continue;if(e.name.startsWith('.pending-')){pendingFiles++;continue;}if(e.regular&&e.name.startsWith('obj-')&&SHA.test(e.name.slice(4))){if(!live.has(e.name.slice(4)))candidates.push(e.name);}else unexpected.push(e.name);}
 return {head:trusted,liveObjects:live.size,liveBytes:[...live.values()].reduce((n,o)=>n+o.bytes,0),indexReferences:indexReads,chunkReferences:chunkReads,orphanCandidates:candidates,pendingFiles,unexpected,readOnly:true};
}
