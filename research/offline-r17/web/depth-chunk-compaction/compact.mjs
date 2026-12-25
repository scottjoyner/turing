import {open,opendir,lstat,realpath,mkdtemp,rm} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {createJournal} from '../depth-chunk-journal/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
const SHA=/^[a-f0-9]{64}$/,MAX=24576,DOMAIN='turing/depth-chunk-journal/v1';
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
async function privateDir(p){const s=await lstat(p);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');return realpath(p);}
async function syncDir(p){const f=await open(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(p){const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('file budget');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('file budget');return b.subarray(0,n);}finally{await f.close();}}
async function inventory(dir,limit){const names=[];for await(const e of await opendir(dir)){if(names.length===limit)throw Error('inventory capacity');names.push(e.name);}return names.sort();}
// Non-destructive offline compaction: never unlink or rewrite source objects.
// Caller must quiesce writers for the handoff; no automatic directory switch.
export async function compact({source,destinationParent,trustedHead,maxEntries=4096}){
 if(!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>4096)throw Error('inventory budget');
 if(!trustedHead||!Number.isInteger(trustedHead.seq)||trustedHead.seq<0||trustedHead.seq>16||!SHA.test(trustedHead.tag))throw Error('trusted head');
 const h={seq:trustedHead.seq,tag:trustedHead.tag};
 const bin=source.moduleBytes;if(!(bin instanceof Uint8Array)||!(bin.buffer instanceof ArrayBuffer)||bin.length<8||bin.length>65536)throw Error('module budget');
 const config={dir:source.dir,key:source.key,stream:source.stream,moduleBytes:new Uint8Array(bin),moduleHash:source.moduleHash,maxChunks:source.maxChunks??64};
 const src=await privateDir(config.dir),parent=await privateDir(destinationParent),rel=relative(src,parent);if(!rel||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('../')))throw Error('destination inside source');config.dir=src;
 const initial=await inventory(src,maxEntries),journal=await createJournal(config),before=await journal.recover(h);
 const files=new Map(),reachable=new Set();
 async function retain(name){if(files.has(name))return files.get(name);const b=await read(join(src,name));files.set(name,b);return b;}
 async function object(hash){if(typeof hash!=='string'||!SHA.test(hash))throw Error('object address');const name='obj-'+hash,b=await retain(name);if(await digest(b)!==hash)throw Error('object digest');reachable.add(name);return JSON.parse(b.toString('utf8'));}
 for(let i=1;i<=h.seq;i++){
  const b=await retain('frame-'+String(i).padStart(2,'0')+'.json'),r=JSON.parse(b.toString('utf8')).record,p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));
  if(!Array.isArray(p)||p.length!==7||p[0]!==DOMAIN||p[1]!==config.moduleHash||p[2]!==config.maxChunks||p[4]!==i)throw Error('record binding');
  const index=await object(p[6]);if(!Array.isArray(index)||index[0]!=='turing/chunk-index/v1'||!Array.isArray(index[1])||index[1].length>config.maxChunks)throw Error('index format');
  for(const entry of index[1]){if(!Array.isArray(entry)||entry.length!==4)throw Error('index entry');await object(entry[3]);}
 }
 if(files.size>16*(1+65))throw Error('copy capacity');
 const target=await mkdtemp(join(parent,'chunk-compact-'));let done=false;
 try{
  let copiedBytes=0;for(const [name,b] of files){const f=await open(join(target,name),'wx',0o600);try{await f.writeFile(b);await f.sync();}finally{await f.close();}copiedBytes+=b.length;}
  await syncDir(target);const restored=await (await createJournal({...config,dir:target})).recover(h);
  if(!same(restored.head,before.head)||JSON.stringify(restored)!==JSON.stringify(before))throw Error('compaction parity');
  if(JSON.stringify(await inventory(src,maxEntries))!==JSON.stringify(initial))throw Error('source inventory changed');
  if(JSON.stringify(await journal.recover(h))!==JSON.stringify(before))throw Error('source state changed');
  for(const [name,b] of files)if(!(await read(join(src,name))).equals(b))throw Error('source bytes changed');
  await syncDir(parent);done=true;
  return {directory:target,head:h,indexHash:restored.indexHash,records:h.seq,reachableObjects:reachable.size,copiedBytes,omittedObjects:initial.filter(n=>/^obj-[a-f0-9]{64}$/.test(n)&&!reachable.has(n)).length,omittedOther:initial.filter(n=>!files.has(n)&&!/^obj-[a-f0-9]{64}$/.test(n)).length};
 }finally{if(!done)await rm(target,{recursive:true,force:true});}
}
