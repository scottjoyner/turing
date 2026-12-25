import {open,link,unlink,readdir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createWorld} from '../depth-chunks/world.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
const DOMAIN='turing/depth-chunk-journal/v1',enc=new TextEncoder(),SHA=/^[a-f0-9]{64}$/,MAX=24576,LIMIT=16;
const name=i=>`frame-${String(i).padStart(2,'0')}.json`;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('trusted head');return {seq:h.seq,tag:h.tag};}
function bytes(b,min,max){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<min||b.length>max)throw Error('binary budget');return new Uint8Array(b);}
async function syncDir(dir){const d=await open(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await d.sync();}finally{await d.close();}}
async function boundedRead(path){const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('record size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('record size');return b.subarray(0,n).toString('utf8');}finally{await f.close();}}
function canonical(record,frame){return JSON.stringify({record,frame:Buffer.from(frame).toString('base64')});}
function decode(raw){const a=JSON.parse(raw);if(!a||typeof a.frame!=='string'||a.frame.length>21976||!a.record)throw Error('record format');const b=new Uint8Array(Buffer.from(a.frame,'base64'));if(b.length<100||b.length>16480||canonical(a.record,b)!==raw)throw Error('record format');return {record:a.record,frame:b};}
function payload(moduleHash,maxChunks,frameHash,worldHead,indexHash){return enc.encode(JSON.stringify([DOMAIN,moduleHash,maxChunks,frameHash,worldHead.seq,worldHead.tag,indexHash]));}
// Canonical immutable chunk objects and a content-addressed index. The frame record
// is the only publication point; unreferenced objects are not admitted state.
async function objects(snapshot){
 const groups=new Map(),entries=[],blobs=[];
 for(const v of snapshot.result.voxels){const c=v.slice(0,3).map(x=>Math.floor(x/8)),k=c.join(',');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(v);}
 for(const [x,y,z] of snapshot.result.chunks){const c=[x,y,z],raw=JSON.stringify(['turing/chunk/v1',c,groups.get(c.join(','))]);const hash=await digest(enc.encode(raw));entries.push([...c,hash]);blobs.push({hash,raw});}
 const raw=JSON.stringify(['turing/chunk-index/v1',entries]),indexHash=await digest(enc.encode(raw));blobs.push({hash:indexHash,raw});return {indexHash,blobs};
}
async function put(dir,hash,raw){
 if(Buffer.byteLength(raw)>MAX)throw Error('object budget');const dest=join(dir,'obj-'+hash),tmp=join(dir,'.pending-'+randomUUID());let created=false;
 try{const f=await open(tmp,'wx',0o600);created=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}
  try{await link(tmp,dest);}catch(e){if(e.code!=='EEXIST')throw e;if(await boundedRead(dest)!==raw)throw Error('object mismatch');}
 }finally{if(created)await unlink(tmp);}
}
export async function createJournal({dir,key,stream,moduleBytes,moduleHash,maxChunks=64,phase=async()=>{}}){
 if(typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||typeof moduleHash!=='string'||!SHA.test(moduleHash))throw Error('journal contract');
 const bin=bytes(moduleBytes,8,65536);const fresh=()=>createWorld(bin,moduleHash,{maxChunks});await fresh();
 const stat=await lstat(dir);if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error('private journal directory');let busy=false,cache=null,projected=0,reused=0,objectReads=0;
 function metrics(){return {projectedSamples:projected,reusedRecords:reused,objectReads};}
 async function exclusive(fn){if(busy)throw Error('journal busy');busy=true;try{return await fn();}catch(e){cache=null;throw e;}finally{busy=false;}}
 async function load(trusted,allowPending){
  const files=(await readdir(dir)).filter(n=>n.startsWith('frame-')).sort();
  if(files.length>LIMIT||files.some((n,i)=>n!==name(i+1)))throw Error('journal sequence');
  if(files.length<trusted.seq||files.length>trusted.seq+(allowPending?1:0))throw Error('journal length');
  const raws=[];for(const n of files)raws.push(await boundedRead(join(dir,n)));const entries=raws.map(decode);
  const records=entries.map(e=>e.record),actual=records.length?head(records.at(-1)):genesis();await verifyChain(key,stream,records,actual,LIMIT);
  if(!same(trusted.seq?head(records[trusted.seq-1]):genesis(),trusted))throw Error('trusted head mismatch');
  const matches=cache&&cache.raws.length<=raws.length&&cache.raws.every((raw,i)=>raw===raws[i]);
  const start=matches?cache.raws.length:0,world=matches?cache.world:await fresh(),history=matches?new Map(cache.history):new Map();
  let snapshot=world.snapshot(),indexHash=matches?cache.indexHash:null;cache=null;reused+=start;
  for(const {record,frame} of entries.slice(start)){const frameHash=await digest(frame);snapshot=await world.append(frame,frameHash,snapshot.head);projected+=parse(frame).depth.length;const o=await objects(snapshot);indexHash=o.indexHash;
   if(record.payload!==Buffer.from(payload(moduleHash,maxChunks,frameHash,snapshot.head,indexHash)).toString('hex'))throw Error('replay binding');
   for(const {hash,raw} of o.blobs){if(history.has(hash)&&history.get(hash)!==raw)throw Error('object collision');history.set(hash,raw);}
  }
  // Recheck every historical object, including superseded versions, once per operation.
  for(const [hash,raw] of history){objectReads++;if(await boundedRead(join(dir,'obj-'+hash))!==raw)throw Error('object mismatch');}
  await syncDir(dir);cache={world,raws,history,indexHash};return {actual,world,snapshot,indexHash,raws,history,pending:actual.seq!==trusted.seq};
 }
 async function recover(expected,{allowPending=false}={}){const trusted=head(expected);return exclusive(async()=>{const r=await load(trusted,allowPending===true);return {head:r.actual,pending:r.pending,snapshot:r.snapshot,indexHash:r.indexHash};});}
 async function append(frameBytes,expectedHash,expected){const trusted=head(expected),frame=bytes(frameBytes,100,16480);return exclusive(async()=>{
  if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(frame)!==expectedHash)throw Error('frame digest');if(trusted.seq>=LIMIT)throw Error('journal capacity');if(parse(frame).seq!==trusted.seq+1)throw Error('frame sequence');
  const r=await load(trusted,false);cache=null;const snapshot=await r.world.append(frame,expectedHash,r.snapshot.head),o=await objects(snapshot);projected+=parse(frame).depth.length;
  const record=await seal(key,stream,trusted,payload(moduleHash,maxChunks,expectedHash,snapshot.head,o.indexHash)),next=head(record),raw=canonical(record,frame);
  if(Buffer.byteLength(raw)>MAX)throw Error('record budget');
  for(const b of o.blobs)await put(dir,b.hash,b.raw);await syncDir(dir);await phase('objects-synced');
  const tmp=join(dir,'.pending-'+randomUUID()),dest=join(dir,name(next.seq));let created=false;
  try{const f=await open(tmp,'wx',0o600);created=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}
   await phase('before-link');try{await link(tmp,dest);}catch(e){if(e.code==='EEXIST')throw Error('publication conflict');throw e;}
   await phase('after-link');await syncDir(dir);await phase('after-sync');for(const {hash,raw} of o.blobs)r.history.set(hash,raw);cache={world:r.world,raws:[...r.raws,raw],history:r.history,indexHash:o.indexHash};return {head:next,pending:false,snapshot,indexHash:o.indexHash};
  }finally{if(created)await unlink(tmp);}
 });}
 return Object.freeze({recover,append,metrics});
}
