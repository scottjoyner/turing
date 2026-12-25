import {open,link,unlink,opendir,lstat,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
const SHA=/^[a-f0-9]{64}$/,STREAM=/^[a-zA-Z0-9_-]{1,64}$/,LIMIT=16,MAX=2048;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const name=i=>'authority-'+String(i).padStart(2,'0')+'.json';
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag)||(h.seq===0&&!same(h,genesis())))throw Error('trusted head');return {seq:h.seq,tag:h.tag};}
async function directory(p){const s=await lstat(p);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');return realpath(p);}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
async function sync(p){const f=await open(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(p){const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('receipt size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('receipt size');const raw=b.subarray(0,n).toString('utf8'),v=JSON.parse(raw);if(!v||JSON.stringify({seq:v.seq,prev:v.prev,payload:v.payload,tag:v.tag})!==raw)throw Error('receipt format');return v;}finally{await f.close();}}
// Additive R39 chunk authority; original journal ABI remains unchanged.
// External minimum is required on every open, and advances monotonically in memory.
export async function openAuthority({journal,authority,minimumHead,initialize=false,phase=async()=>{}}){
 let floor=head(minimumHead),busy=false;
 const maxChunks=journal?.maxChunks??64;
 if(!journal||!authority||typeof journal.dir!=='string'||typeof authority.dir!=='string'||typeof journal.stream!=='string'||!STREAM.test(journal.stream)||typeof authority.stream!=='string'||!STREAM.test(authority.stream)||journal.stream===authority.stream||typeof journal.moduleHash!=='string'||!SHA.test(journal.moduleHash)||!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>64||!journal.key||!authority.key||journal.key===authority.key)throw Error('authority configuration');
 const bin=journal.moduleBytes;if(!(bin instanceof Uint8Array)||!(bin.buffer instanceof ArrayBuffer)||bin.length<8||bin.length>65536)throw Error('module budget');
 const config={...journal,moduleBytes:new Uint8Array(bin),maxChunks},anchorDir=authority.dir;
 const key=authority.key,stream=authority.stream,binding=['turing/chunk-authority/v1',config.stream,config.moduleHash,maxChunks];
 const dir=await directory(anchorDir),jdir=await directory(config.dir);if(inside(dir,jdir)||inside(jdir,dir))throw Error('separate directories required');
 const payload=h=>new TextEncoder().encode(JSON.stringify([...binding,h.seq,h.tag]));
 const j=await createJournal({...config,dir:jdir});
 async function files(){const a=[];let scanned=0;for await(const e of await opendir(dir)){if(++scanned>256)throw Error('authority inventory budget');if(e.name.startsWith('authority-'))a.push(e.name);}return a.sort();}
 async function load(){const a=await files();if(!a.length)throw Error('authority not initialized');if(a.length>LIMIT+1||a.some((n,i)=>n!==name(i)))throw Error('authority sequence');const records=[];for(const n of a)records.push(await read(join(dir,n)));const last=records.at(-1),chain={seq:last.seq,tag:last.tag};await verifyChain(key,stream,records,chain,LIMIT+1);
  const heads=records.map((r,i)=>{const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8')),h=head({seq:p[4],tag:p[5]});if(h.seq!==i||Buffer.from(payload(h)).toString('hex')!==r.payload)throw Error('authority binding');return h;});
  if(!heads[floor.seq]||!same(heads[floor.seq],floor))throw Error('authority below trusted minimum');await sync(dir);floor=head(heads.at(-1));return {head:head(floor),chain};}
 async function publish(chain,h){const record=await seal(key,stream,chain,payload(h)),raw=JSON.stringify(record);if(Buffer.byteLength(raw)>MAX)throw Error('receipt budget');const tmp=join(dir,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}await phase('before-link');try{await link(tmp,join(dir,name(h.seq)));}catch(e){if(e.code==='EEXIST')throw Error('authority conflict');throw e;}await phase('after-link');await sync(dir);await phase('after-sync');}finally{if(made)await unlink(tmp);}}
 async function refresh(allowPending){const a=await load(),r=await j.recover(a.head,{allowPending});const h=head(r.head);if((r.pending!==true&&!same(h,a.head))||(r.pending===true&&(!allowPending||h.seq!==a.head.seq+1)))throw Error('journal recovery contract');floor=head(a.head);return {...r,head:h,anchoredHead:head(a.head),pending:r.pending===true};}
 if(initialize===true){if(floor.seq!==0)throw Error('initialization requires genesis');if((await files()).length)throw Error('authority already initialized');const r=await j.recover(genesis());if(r.pending||!same(r.head,genesis()))throw Error('nonempty journal');await publish(genesis(),genesis());}
 await refresh(true);
 async function exclusive(fn){if(busy)throw Error('authority busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function advance(expected,operation){const h=head(expected);return exclusive(async()=>{const a=await load();if(!same(a.head,h))throw Error('stale authority');const r=await operation(h),next=head(r.head);if(next.seq!==h.seq+1)throw Error('authority successor');await publish(a.chain,next);floor=head(next);return {...r,head:next,anchoredHead:head(next),pending:false};});}
 async function append(b,hash,expected){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<100||b.length>16480)throw Error('frame bytes');const copy=new Uint8Array(b);return advance(expected,h=>j.append(copy,hash,h));}
 async function adopt(expected,successor){const next=head(successor);return advance(expected,async h=>{const r=await j.recover(h,{allowPending:true});if(!r.pending||!same(r.head,next))throw Error('pending successor mismatch');return r;});}
 return Object.freeze({recover:({allowPending=false}={})=>exclusive(()=>refresh(allowPending===true)),append,adopt,minimumHead:()=>head(floor)});
}
