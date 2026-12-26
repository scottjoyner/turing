import {open,link,unlink,lstat,realpath,opendir} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
const MAX=84+128*2052,MIN=84,SHA=/^[a-f0-9]{64}$/;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>16||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&h.tag!=='0'.repeat(64)))throw Error('trusted head');return {seq:h.seq,tag:h.tag};}
function copy(b){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<MIN||b.length>MAX)throw Error('checkpoint size');return new Uint8Array(b);}
const name=h=>'checkpoint-'+String(h.seq).padStart(2,'0')+'-'+h.tag+'.bin';
async function identity(p){const s=await lstat(p,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private checkpoint directory');return [String(s.dev),String(s.ino)];}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<MIN||s.size>MAX)throw Error('checkpoint size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('checkpoint size');return b.subarray(0,n);}finally{await f.close();}}
// Caller supplies the trusted R48B/R48C journal capability, never a digest from the checkpoint itself.
// This store publishes immutable exact-head snapshots, not an atomic journal/checkpoint transaction.
export async function openCheckpointStore({dir,journal,maxEntries=64,phase=async()=>{}}){
 if(typeof dir!=='string'||!dir||typeof journal?.recoverCheckpoint!=='function'||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>64||typeof phase!=='function')throw Error('store contract');
 const input=resolve(dir);await identity(input);dir=await realpath(input);const id=await identity(dir),verify=journal.recoverCheckpoint.bind(journal);let busy=false;
 async function check(){const now=await identity(dir);if(now[0]!==id[0]||now[1]!==id[1])throw Error('checkpoint directory changed');}
 async function inventory(){let n=0;for await(const e of await opendir(dir)){if(++n>maxEntries)throw Error('checkpoint inventory budget');}return n;}
 async function exclusive(fn){if(busy)throw Error('checkpoint store busy');busy=true;try{await check();return await fn();}finally{busy=false;}}
 async function verified(bytes,h){const r=await verify(new Uint8Array(bytes),{...h});if(!r||!r.head||!same(r.head,h)||r.pending!==false||!r.state||r.state.seq!==h.seq||!SHA.test(r.state.stateHash))throw Error('checkpoint verification contract');return structuredClone(r.state);}
 async function load(expected){const h=head(expected);return exclusive(async()=>{await inventory();const bytes=await read(join(dir,name(h))),state=await verified(bytes,h);await check();return {head:h,state,bytes:new Uint8Array(bytes)};});}
 async function publish(input,expected){const bytes=copy(input),h=head(expected);return exclusive(async()=>{
  const state=await verified(bytes,h),dest=join(dir,name(h));await check();const n=await inventory();
  async function existing(){try{const old=await read(dest);if(!old.equals(Buffer.from(bytes)))throw Error('checkpoint conflict');await sync(dir);return {head:h,state,bytes:bytes.length,reused:true};}catch(e){if(e.code==='ENOENT')return null;throw e;}}
  const prior=await existing();if(prior)return prior;if(n+2>maxEntries)throw Error('checkpoint inventory budget');
  const tmp=join(dir,'.pending-'+randomUUID());let made=false;
  try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}
   await phase('before-link');await check();try{await link(tmp,dest);}catch(e){if(e.code!=='EEXIST')throw e;const r=await existing();if(!r)throw Error('checkpoint publication conflict');return r;}
   await phase('after-link');await sync(dir);await phase('after-sync');return {head:h,state,bytes:bytes.length,reused:false};
  }finally{if(made)await unlink(tmp);}
 });}
 return Object.freeze({publish,load});
}
