import {open,lstat,realpath,opendir,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {openChunkAnchor,openCheckpointChunkAnchor} from '../depth-chunk-anchor/anchor.mjs';
import {compact} from '../depth-chunk-compaction/compact.mjs';
const LIMIT=32,MAX=4096,SHA=/^[0-9a-f]{64}$/,STREAM=/^[a-zA-Z0-9_-]{1,64}$/;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const name=n=>'generation-'+String(n).padStart(2,'0')+'.json';
function head(h,max=LIMIT){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>max||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&!same(h,genesis())))throw Error('trusted token');return {seq:h.seq,tag:h.tag};}
async function identity(dir){const s=await lstat(dir,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return [await realpath(dir),String(s.dev),String(s.ino)];}
function inside(a,b){const p=relative(a,b);return !p||(!isAbsolute(p)&&p!=='..'&&!p.startsWith('../'));}
function separate(...dirs){for(let i=0;i<dirs.length;i++)for(let j=i+1;j<dirs.length;j++)if(inside(dirs[i][0],dirs[j][0])||inside(dirs[j][0],dirs[i][0])||(dirs[i][1]===dirs[j][1]&&dirs[i][2]===dirs[j][2]))throw Error('distinct directories');}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('generation size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('generation size');const raw=b.subarray(0,n).toString('utf8'),r=JSON.parse(raw);if(JSON.stringify({seq:r.seq,prev:r.prev,payload:r.payload,tag:r.tag})!==raw)throw Error('generation format');return r;}finally{await f.close();}}
// Linux flock operates on the inherited open file description. The parent owns
// that descriptor until the entire asynchronous operation finishes or exits.
export async function openFencedChunkAnchor({journal,anchor,control,minimumHead,minimumGeneration,initialize=false,adoptGeneration=false,phase=async()=>{}}){
 const floor=head(minimumHead,16),expected=head(minimumGeneration);
 if(!journal||!anchor||!control||!STREAM.test(control.stream)||[journal.stream,anchor.stream].includes(control.stream)||!control.key||control.key===journal.key||control.key===anchor.key)throw Error('distinct fence configuration');
 if(!(journal.moduleBytes instanceof Uint8Array)||!(journal.moduleBytes.buffer instanceof ArrayBuffer)||journal.moduleBytes.length<8||journal.moduleBytes.length>65536)throw Error('module bytes');
 journal={...journal,moduleBytes:new Uint8Array(journal.moduleBytes)};anchor={...anchor};control={...control};
 const ci=await identity(control.dir),ai=await identity(anchor.dir),ji=await identity(journal.dir);separate(ci,ai,ji);
 const dir=ci[0],lock=join(dir,'.lock');journal.dir=ji[0];anchor.dir=ai[0];
 const binding=['turing/chunk-fence/v1',ci,ai,journal.stream,anchor.stream,journal.moduleHash,journal.maxChunks??64];
 let token,session,observed={...expected};
 async function locked(fn,create=false){
  if(!equal(await identity(dir),ci)||!equal(await identity(anchor.dir),ai))throw Error('directory identity');
  const f=await open(lock,C.O_RDWR|C.O_NOFOLLOW|C.O_NONBLOCK|(create?C.O_CREAT:0),0o600);
  try{const s=await f.stat({bigint:true});if(!s.isFile()||(s.mode&0o077n)!==0n||s.nlink!==1n)throw Error('lock identity');
   const r=spawnSync('flock',['-n','-x','3'],{stdio:['ignore','ignore','pipe',f.fd],timeout:5000});if(r.error)throw r.error;if(r.status!==0)throw Error('fence busy or unavailable');
   const l=await lstat(lock,{bigint:true});if(l.dev!==s.dev||l.ino!==s.ino||!l.isFile())throw Error('lock replaced');
   return await fn();
  }finally{await f.close();}
 }
 async function load(empty=false){const names=[];let n=0;for await(const e of await opendir(dir)){if(++n>256)throw Error('fence inventory budget');if(e.name.startsWith('generation-'))names.push(e.name);}names.sort();if(names.length>LIMIT||names.some((v,i)=>v!==name(i+1)))throw Error('generation sequence');if(!names.length){if(observed.seq)throw Error('stale generation: generation below trusted minimum');if(empty)return null;throw Error('fence uninitialized');}
  const records=[];for(const n of names)records.push(await read(join(dir,n)));const t=head(records.at(-1));await verifyChain(control.key,control.stream,records,t,LIMIT);let active;
  for(const r of records){const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));if(!Array.isArray(p)||p.length!==3||!equal(p[0],binding)||!Array.isArray(p[1])||p[1].length!==3||p[1].some(x=>typeof x!=='string'))throw Error('generation binding');active={token:head(r),previous:{seq:r.seq-1,tag:r.prev},identity:p[1],handoffHead:head(p[2],16)};}
  const prefix=observed.seq?records[observed.seq-1]:genesis();
  if(!prefix||!same(observed,prefix))throw Error('stale generation: generation below trusted minimum');
  await sync(dir);observed=head(active.token);return active;
 }
 async function publish(previous,id,h){if(!same(previous,observed))throw Error('stale generation');if(previous.seq>=LIMIT)throw Error('generation capacity');const payload=new TextEncoder().encode(JSON.stringify([binding,id,h])),r=await seal(control.key,control.stream,previous,payload),tmp=join(dir,'.pending-'+randomUUID());let created=false;
  try{const f=await open(tmp,'wx',0o600);created=true;try{await f.writeFile(JSON.stringify(r));await f.sync();}finally{await f.close();}await phase('before-link');await link(tmp,join(dir,name(r.seq)));await phase('after-link');await sync(dir);observed=head(r);await phase('after-sync');return head(r);}finally{if(created)await unlink(tmp);}
 }
 await locked(async()=>{
  if(initialize){if(expected.seq!==0||await load(true))throw Error('fence already initialized');const audit=await openChunkAnchor({journal,anchor,minimumHead:floor}),r=await audit.recover();if(!same(r.head,floor))throw Error('provision requires exact head');token=await publish(genesis(),ji,r.head);}
  else{const a=await load();if(!(same(a.token,expected)||(adoptGeneration===true&&same(a.previous,expected)))||!equal(a.identity,ji))throw Error('stale generation');if(floor.seq===a.handoffHead.seq&&!same(floor,a.handoffHead))throw Error('handoff head mismatch');if(floor.seq<a.handoffHead.seq)throw Error('head below handoff');token=a.token;}
  session=await openCheckpointChunkAnchor({journal,anchor,minimumHead:floor});
 },initialize);
 async function guard(fn){return locked(async()=>{const a=await load();if(!same(token,a.token)||!equal(a.identity,ji)||!equal(await identity(journal.dir),ji))throw Error('stale generation');return fn();});}
 async function finishHandoff(destination,h){
  const target=await identity(destination);separate(ci,ai,ji,target);
  const current=await openChunkAnchor({journal,anchor,minimumHead:session.minimumHead()}),before=await current.recover();if(!same(before.head,h))throw Error('handoff head mismatch');
  const next=await openChunkAnchor({journal:{...journal,dir:target[0]},anchor,minimumHead:h}),after=await next.recover();if(!equal(before,after))throw Error('handoff state mismatch');
  const generation=await publish(token,target,h);return {generation,head:h};
 }
 async function handoff(destination,expectedHead){const h=head(expectedHead,16);return guard(()=>finishHandoff(destination,h));}
 async function compactHandoff(destinationParent,expectedHead){const h=head(expectedHead,16);return guard(async()=>{const parent=await identity(destinationParent);separate(ci,ai,ji,parent);const audit=await openChunkAnchor({journal,anchor,minimumHead:session.minimumHead()}),state=await audit.recover();if(!same(state.head,h))throw Error('handoff head mismatch');const result=await compact({source:journal,destinationParent:parent[0],trustedHead:h});return {...result,...await finishHandoff(result.directory,h)};});}
 return Object.freeze({generation:()=>({...token}),minimumGeneration:()=>({...observed}),minimumHead:()=>session.minimumHead(),recover:opts=>guard(()=>session.recover(opts)),append:(b,d,h)=>{if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<100||b.length>16480)throw Error('frame bytes');const copy=new Uint8Array(b),e=head(h,16);return guard(()=>session.append(copy,d,e));},adopt:(h,n)=>{const e=head(h,16),v=head(n,16);return guard(()=>session.adopt(e,v));},handoff,compactHandoff});
}
