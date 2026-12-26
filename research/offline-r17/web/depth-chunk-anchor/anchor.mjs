import {open,link,unlink,opendir,lstat,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {createJournal as createCachedJournal} from '../depth-chunk-cache/journal.mjs';
import {createJournal as createCheckpointJournal} from '../depth-chunk-resume/journal.mjs';
const SHA=/^[a-f0-9]{64}$/,STREAM=/^[a-zA-Z0-9_-]{1,64}$/,MAX=2048,LIMIT=16;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const name=i=>'anchor-'+String(i).padStart(2,'0')+'.json';
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag)||(h.seq===0&&!same(h,genesis())))throw Error('invalid head');return {seq:h.seq,tag:h.tag};}
async function privateDir(p){const s=await lstat(p);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory required');return s;}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
async function syncDir(p){const f=await open(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(p){const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('anchor size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('anchor size');const raw=b.subarray(0,n).toString('utf8'),r=JSON.parse(raw);if(!r||JSON.stringify({seq:r.seq,prev:r.prev,payload:r.payload,tag:r.tag})!==raw)throw Error('anchor format');return r;}finally{await f.close();}}
// Separate local chunk authority with mandatory retained minimum; not a hardware counter.
export function openChunkAnchor(config){return openWithJournal(config,createJournal);}
export function openCachedChunkAnchor(config){return openWithJournal(config,createCachedJournal);}
export function openCheckpointChunkAnchor(config){return openWithJournal(config,createCheckpointJournal);}
async function openWithJournal({journal,anchor,minimumHead,initialize=false,phase=async()=>{}},factory){
 let floor=head(minimumHead);if(initialize===true&&floor.seq!==0)throw Error('initialization requires genesis minimum');
 if(!journal||!anchor||typeof journal.dir!=='string'||typeof anchor.dir!=='string'||!STREAM.test(journal.stream)||!STREAM.test(anchor.stream)||journal.stream===anchor.stream||typeof journal.moduleHash!=='string'||!SHA.test(journal.moduleHash)||!anchor.key||!journal.key||anchor.key===journal.key)throw Error('distinct anchor configuration required');
 const maxChunks=journal.maxChunks??64;if(!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>64)throw Error('chunk budget');
 if(!(journal.moduleBytes instanceof Uint8Array)||!(journal.moduleBytes.buffer instanceof ArrayBuffer)||journal.moduleBytes.length<8||journal.moduleBytes.length>65536)throw Error('module bytes');
 journal={...journal,maxChunks,moduleBytes:new Uint8Array(journal.moduleBytes)};anchor={...anchor};
 const ap=resolve(anchor.dir),jp=resolve(journal.dir),stream=anchor.stream,key=anchor.key;
 const a=await privateDir(ap),b=await privateDir(jp),dir=await realpath(ap),jdir=await realpath(jp);if((a.dev===b.dev&&a.ino===b.ino)||inside(dir,jdir)||inside(jdir,dir))throw Error('distinct directories required');
 const binding=['turing/depth-chunk-anchor/v1',journal.stream,journal.moduleHash,maxChunks];
 const payload=h=>new TextEncoder().encode(JSON.stringify([...binding,h.seq,h.tag]));
 const j=await factory({...journal,dir:jdir});let busy=false;
 async function exclusive(fn){if(busy)throw Error('anchor busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function inventory(){const files=[];let scanned=0;for await(const e of await opendir(dir)){if(++scanned>256)throw Error('anchor inventory budget');if(e.name.startsWith('anchor-'))files.push(e.name);}return files.sort();}
 async function load(){
  const files=await inventory();
  if(!files.length)throw Error('anchor not initialized');
  if(files.length>LIMIT+1||files.some((n,i)=>n!==name(i)))throw Error('anchor sequence');
  const records=[];for(const n of files)records.push(await read(join(dir,n)));
  const last=records.at(-1),chain={seq:last.seq,tag:last.tag};await verifyChain(key,stream,records,chain,LIMIT+1);
  const heads=records.map((r,i)=>{const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8')),h=head({seq:p[4],tag:p[5]});if(h.seq!==i||Buffer.from(payload(h)).toString('hex')!==r.payload)throw Error('anchor binding');return h;});
  if(!heads[floor.seq]||!same(heads[floor.seq],floor))throw Error('anchor below trusted minimum');
  await syncDir(dir);floor=head(heads.at(-1));return {head:head(floor),chain};
 }
 async function publish(chain,h){
  const record=await seal(key,stream,chain,payload(h)),raw=JSON.stringify(record);if(Buffer.byteLength(raw)>MAX)throw Error('anchor size');
  const temp=join(dir,'.pending-'+randomUUID());let created=false;
  try{const f=await open(temp,'wx',0o600);created=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}
   await phase('before-link');try{await link(temp,join(dir,name(h.seq)));}catch(e){if(e.code==='EEXIST')throw Error('anchor publication conflict');throw e;}
   await phase('after-link');await syncDir(dir);await phase('after-sync');
  }finally{if(created)await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
 }
 if(initialize===true){if((await inventory()).length)throw Error('anchor already initialized');await j.recover(genesis());await publish(genesis(),genesis());}
 else {const a=await load();await j.recover(a.head,{allowPending:true});floor=head(a.head);}
 async function recover({allowPending=false}={}){
  return exclusive(async()=>{const a=await load(),r=await j.recover(a.head,{allowPending:allowPending===true});floor=head(a.head);return {...r,anchoredHead:a.head};});
 }
 async function advance(expected,operation){const h=head(expected);return exclusive(async()=>{
  const a=await load();if(!same(h,a.head))throw Error('stale anchor');
  const r=await operation(h);if(r.head.seq!==h.seq+1)throw Error('anchor successor');
  await publish(a.chain,r.head);floor=head(r.head);return {...r,anchoredHead:r.head,pending:false};
 });}
 async function append(bytes,hash,expected){
  if(!(bytes instanceof Uint8Array)||!(bytes.buffer instanceof ArrayBuffer)||bytes.length<100||bytes.length>16480)throw Error('frame bytes');const copy=new Uint8Array(bytes);
  return advance(expected,h=>j.append(copy,hash,h));
 }
 async function adopt(expected,successor){const next=head(successor);return advance(expected,async h=>{const r=await j.recover(h,{allowPending:true});if(!r.pending||!same(next,r.head))throw Error('pending successor mismatch');return r;});}
 return Object.freeze({recover,append,adopt,minimumHead:()=>({...floor}),...((factory===createCachedJournal||factory===createCheckpointJournal)?{metrics:()=>j.metrics()}: {})});
}
