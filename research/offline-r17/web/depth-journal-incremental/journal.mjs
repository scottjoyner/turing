import {open,link,unlink,readdir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createSeries} from '../depth-incremental/series.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
const DOMAIN='turing/depth-incremental-journal/v1',enc=new TextEncoder(),SHA=/^[a-f0-9]{64}$/,MAX=24576,LIMIT=16;
const name=i=>`frame-${String(i).padStart(2,'0')}.json`;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('trusted head');return {seq:h.seq,tag:h.tag};}
function bytes(b,min,max){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<min||b.length>max)throw Error('binary budget');return new Uint8Array(b);}
async function syncDir(dir){const d=await open(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await d.sync();}finally{await d.close();}}
async function boundedRead(path){const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('record size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('record size');return b.subarray(0,n).toString('utf8');}finally{await f.close();}}
function canonical(record,frame){return JSON.stringify({record,frame:Buffer.from(frame).toString('base64')});}
function decode(raw){const a=JSON.parse(raw);if(!a||typeof a.frame!=='string'||a.frame.length>21976||!a.record)throw Error('record format');const b=new Uint8Array(Buffer.from(a.frame,'base64'));if(b.length<100||b.length>16480||canonical(a.record,b)!==raw)throw Error('record format');return {record:a.record,frame:b};}
function payload(moduleHash,frameHash,seriesHead){return enc.encode(JSON.stringify([DOMAIN,moduleHash,frameHash,seriesHead.seq,seriesHead.tag]));}
// Additive R35 journal; the legacy replay ABI is deliberately not accepted.
// Requires a trusted private local directory and externally retained HMAC head.
export async function createJournal({dir,key,stream,moduleBytes,moduleHash,phase=async()=>{}}){
 if(typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||typeof moduleHash!=='string'||!SHA.test(moduleHash))throw Error('journal contract');
 const bin=bytes(moduleBytes,8,65536);if(await digest(bin)!==moduleHash)throw Error('module digest');
 const stat=await lstat(dir);if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error('private journal directory');
 // Validate ABI even for an empty journal. Cache is private and never authoritative.
 let cache={series:await createSeries(bin,moduleHash),raws:[]},busy=false,projected=0,reused=0;
 function metrics(){return {projectedSamples:projected,reusedRecords:reused};}
 async function exclusive(fn){if(busy)throw Error('journal busy');busy=true;try{return await fn();}catch(e){cache=null;throw e;}finally{busy=false;}}
 async function load(trusted,allowPending){
  const files=(await readdir(dir)).filter(n=>n.startsWith('frame-')).sort();
  if(files.length>LIMIT||files.some((n,i)=>n!==name(i+1)))throw Error('journal sequence');
  if(files.length<trusted.seq||files.length>trusted.seq+(allowPending?1:0))throw Error('journal length');
  const raws=[];for(const n of files)raws.push(await boundedRead(join(dir,n)));const entries=raws.map(decode);
  const records=entries.map(e=>e.record),actual=records.length?head(records.at(-1)):genesis();
  await verifyChain(key,stream,records,actual,LIMIT);
  const prefix=trusted.seq?head(records[trusted.seq-1]):genesis();if(!same(prefix,trusted))throw Error('trusted head mismatch');
  for(const {record} of entries){const p=JSON.parse(Buffer.from(record.payload,'hex').toString('utf8'));if(!Array.isArray(p)||p.length!==5||p[0]!==DOMAIN||p[1]!==moduleHash)throw Error('journal ABI/domain mismatch');}
  const prefixMatches=cache&&cache.raws.length<=raws.length&&cache.raws.every((raw,i)=>raw===raws[i]);
  const start=prefixMatches?cache.raws.length:0,series=prefixMatches?cache.series:await createSeries(bin,moduleHash);cache=null;reused+=start;let snapshot=series.snapshot();
  for(const {record,frame} of entries.slice(start)){const frameHash=await digest(frame);snapshot=await series.append(frame,frameHash,snapshot.head);projected+=parse(frame).depth.length;const p=payload(moduleHash,frameHash,snapshot.head);if(record.payload!==Buffer.from(p).toString('hex'))throw Error('replay binding');}
  // A reader can observe a linked record before the writer has fsynced its directory.
  await syncDir(dir);
  cache={series,raws};return {actual,series,snapshot,raws,pending:actual.seq!==trusted.seq};
 }
 async function recover(expected,{allowPending=false}={}){const trusted=head(expected);return exclusive(async()=>{const r=await load(trusted,allowPending===true);return {head:r.actual,pending:r.pending,snapshot:r.snapshot};});}
 async function append(frameBytes,expectedHash,expected){
  const trusted=head(expected),frame=bytes(frameBytes,100,16480);return exclusive(async()=>{if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(frame)!==expectedHash)throw Error('frame digest');
  if(trusted.seq>=LIMIT)throw Error('journal capacity');const f=parse(frame);if(f.seq!==trusted.seq+1)throw Error('frame sequence');
  const r=await load(trusted,false);cache=null;const snapshot=await r.series.append(frame,expectedHash,r.snapshot.head);projected+=f.depth.length;
  const record=await seal(key,stream,trusted,payload(moduleHash,expectedHash,snapshot.head)),next=head(record),raw=canonical(record,frame);
  if(Buffer.byteLength(raw)>MAX)throw Error('record budget');
  const tmp=join(dir,'.pending-'+randomUUID()),dest=join(dir,name(next.seq));let created=false;
  try{const handle=await open(tmp,'wx',0o600);created=true;try{await handle.writeFile(raw);await handle.sync();}finally{await handle.close();}
   await phase('before-link');try{await link(tmp,dest);}catch(e){if(e.code==='EEXIST')throw Error('publication conflict');throw e;}
   await phase('after-link');await syncDir(dir);await phase('after-sync');
   cache={series:r.series,raws:[...r.raws,raw]};return {head:next,pending:false,snapshot};
  }finally{if(created)await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
  });
 }
 return Object.freeze({recover,append,metrics});
}
