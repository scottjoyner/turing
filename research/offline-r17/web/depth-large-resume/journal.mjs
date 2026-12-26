import {open,link,unlink,opendir,lstat} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createWorld,LIMITS} from './world.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
const DOMAIN='turing/large-chunk-journal/v1',MAX=24576,enc=new TextEncoder(),SHA=/^[a-f0-9]{64}$/;
const name=i=>'frame-'+String(i).padStart(2,'0')+'.json';
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>16||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&!same(h,genesis())))throw Error('trusted head');return {seq:h.seq,tag:h.tag};}
const payload=(moduleHash,maxChunks,frameHash,state)=>enc.encode(JSON.stringify([DOMAIN,moduleHash,maxChunks,frameHash,state.seq,state.stateHash]));
const canonical=(record,b)=>JSON.stringify({record,frame:Buffer.from(b).toString('base64')});
async function read(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('record budget');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('record budget');const raw=b.subarray(0,n).toString('utf8'),v=JSON.parse(raw);if(!v?.record||typeof v.frame!=='string'||v.frame.length>21976)throw Error('record format');const frame=Buffer.from(v.frame,'base64');if(frame.length<100||frame.length>LIMITS.frameBytes||canonical({seq:v.record.seq,prev:v.record.prev,payload:v.record.payload,tag:v.record.tag},frame)!==raw)throw Error('record format');return {record:v.record,frame};}finally{await f.close();}}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
// Additive frame-only persistence. Replays all historical frames, not R39 objects.
export async function createJournal({dir,key,stream,moduleBytes,moduleHash,maxChunks=128,phase=async()=>{}}){
 if(typeof dir!=='string'||!dir||typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||!(moduleBytes instanceof Uint8Array)||!(moduleBytes.buffer instanceof ArrayBuffer)||moduleBytes.length<8||moduleBytes.length>65536)throw Error('journal contract');
 dir=resolve(dir);const bin=new Uint8Array(moduleBytes),fresh=seed=>createWorld(bin,moduleHash,{maxChunks,seed});await fresh();const s=await lstat(dir);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');let busy=false;
 async function exclusive(fn){if(busy)throw Error('journal busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function history(trusted,allowPending){const files=[];let n=0;for await(const e of await opendir(dir)){if(++n>64)throw Error('inventory budget');if(e.name.startsWith('frame-')){if(!e.isFile())throw Error('frame type');files.push(e.name);}}files.sort();if(files.length>16||files.some((v,i)=>v!==name(i+1)))throw Error('journal sequence');if(files.length<trusted.seq||files.length>trusted.seq+(allowPending?1:0))throw Error('journal length');
  const entries=[];for(const f of files)entries.push(await read(join(dir,f)));const records=entries.map(e=>e.record),actual=records.length?head(records.at(-1)):genesis();await verifyChain(key,stream,records,actual,16);if(!same(trusted.seq?head(records[trusted.seq-1]):genesis(),trusted))throw Error('trusted head mismatch');
  return {entries,actual};}
 async function load(trusted,allowPending){const {entries,actual}=await history(trusted,allowPending);
  const world=await fresh();let state=world.snapshot();for(const {record,frame} of entries){const d=await digest(frame);state=await world.append(frame,d);if(record.payload!==Buffer.from(payload(moduleHash,maxChunks,d,state)).toString('hex'))throw Error('replay binding');}await sync(dir);return {world,head:actual,pending:actual.seq!==trusted.seq,state};}
 async function recover(expected,{allowPending=false}={}){const h=head(expected);return exclusive(async()=>{const {world,...r}=await load(h,allowPending===true);return r;});}
 async function publish(frame,expectedHash,h,world){const state=await world.append(frame,expectedHash),record=await seal(key,stream,h,payload(moduleHash,maxChunks,expectedHash,state)),raw=canonical(record,frame);if(Buffer.byteLength(raw)>MAX)throw Error('record budget');const tmp=join(dir,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}await phase('before-link');await link(tmp,join(dir,name(record.seq)));await phase('after-link');await sync(dir);await phase('after-sync');return {head:head(record),pending:false,state};}finally{if(made)await unlink(tmp);}}
 function frameCopy(input){if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<100||input.length>LIMITS.frameBytes)throw Error('frame bytes');return new Uint8Array(input);}
 function checkpointCopy(input){if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<84||input.length>84+128*2052)throw Error('checkpoint bytes');return new Uint8Array(input);}
 async function admitFrame(frame,expectedHash,h){if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(frame)!==expectedHash)throw Error('frame digest');if(h.seq===16)throw Error('journal capacity');}
 async function append(input,expectedHash,expected){const h=head(expected),frame=frameCopy(input);return exclusive(async()=>{await admitFrame(frame,expectedHash,h);const r=await load(h,false);return publish(frame,expectedHash,h,r.world);});}
 async function exportCheckpoint(expected){const h=head(expected);return exclusive(async()=>{const r=await load(h,false);return {head:r.head,state:r.state,bytes:r.world.checkpoint()};});}
 async function restored(copy,h){const {entries,actual}=await history(h,false),frames=[];let expectedStateHash=(await fresh()).snapshot().stateHash;
  for(const [i,{record,frame}] of entries.entries()){const f=parse(frame),p=JSON.parse(Buffer.from(record.payload,'hex').toString('utf8')),d=await digest(frame);if(f.seq!==i+1||!Array.isArray(p)||p.length!==6||typeof p[5]!=='string'||!SHA.test(p[5])||record.payload!==Buffer.from(payload(moduleHash,maxChunks,d,{seq:f.seq,stateHash:p[5]})).toString('hex'))throw Error('checkpoint journal binding');frames.push({cell:f.cell,positive:f.depth.filter(v=>v>0).length});expectedStateHash=p[5];}
  const world=await fresh({bytes:copy,frames,expectedStateHash});await sync(dir);return {head:actual,pending:false,state:world.snapshot(),world};}
 async function recoverCheckpoint(input,expected){const h=head(expected),copy=checkpointCopy(input);return exclusive(async()=>{const {world,...r}=await restored(copy,h);return r;});}
 async function openCheckpointView(input,expected){const h=head(expected),copy=checkpointCopy(input);return exclusive(async()=>{const r=await restored(copy,h),world=r.world;return Object.freeze({head:()=>({...r.head}),snapshot:()=>world.snapshot(),countAt:world.countAt,query:world.query,metrics:world.metrics});});}
 async function appendCheckpoint(input,expectedHash,expected,checkpoint){const h=head(expected),frame=frameCopy(input),copy=checkpointCopy(checkpoint);return exclusive(async()=>{await admitFrame(frame,expectedHash,h);const r=await restored(copy,h),out=await publish(frame,expectedHash,h,r.world);return {...out,bytes:r.world.checkpoint(),projectedSamples:r.world.metrics().projectedSamples};});}
 return Object.freeze({recover,append,exportCheckpoint,recoverCheckpoint,openCheckpointView,appendCheckpoint});
}
