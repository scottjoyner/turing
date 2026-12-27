import {open,lstat,realpath,opendir,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {openCatalog} from '../depth-world-catalog/catalog.mjs';
const SHA=/^[a-f0-9]{64}$/,ID=/^[A-Za-z0-9_-]{1,64}$/,LIMIT=32;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const name=n=>'generation-'+String(n).padStart(2,'0')+'.json';
function token(h,max=LIMIT){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>max||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&!same(h,genesis())))throw Error('trusted token');return {seq:h.seq,tag:h.tag};}
async function identity(p){const s=await lstat(p,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return [await realpath(p),String(s.dev),String(s.ino)];}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
function separate(ids){for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)if(inside(ids[i][0],ids[j][0])||inside(ids[j][0],ids[i][0])||equal(ids[i].slice(1),ids[j].slice(1)))throw Error('distinct directories');}
async function sync(p){const f=await open(p,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(p){const f=await open(p,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>4096)throw Error('generation size');const b=Buffer.alloc(4097);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>4096)throw Error('generation size');const raw=b.subarray(0,n).toString('utf8'),r=JSON.parse(raw);if(JSON.stringify({seq:r.seq,prev:r.prev,payload:r.payload,tag:r.tag})!==raw)throw Error('generation canonical');return r;}finally{await f.close();}}
async function locate(c){if(!c||!Array.isArray(c.locators)||c.locators.length<1||c.locators.length>8||!c.key||typeof c.stream!=='string'||!ID.test(c.stream))throw Error('catalog configuration');const h=token(c.expectedHead,1);if(h.seq!==1)throw Error('catalog head');const loc=c.locators.map(l=>({...l})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);if(loc.some(l=>typeof l.id!=='string'||!ID.test(l.id)||!l.key)||new Set(loc.map(l=>l.id)).size!==loc.length)throw Error('partition locators');const ids=await Promise.all([c.dir,...loc.map(l=>l.dir)].map(identity));separate(ids);return {config:{dir:ids[0][0],key:c.key,stream:c.stream,expectedHead:h,locators:loc.map((l,i)=>({...l,dir:ids[i+1][0]}))},ids,digest:hash([ids[0],...loc.map((l,i)=>[l.id,ids[i+1]])])};}
async function check(s){for(const id of s.ids)if(!equal(await identity(id[0]),id))throw Error('storage identity changed');}
// Immutable successor snapshots. No in-place writes or multi-partition transaction.
const schema=m=>({cell:m.cell,partitions:m.partitions.map(({head,...p})=>p)});
async function frameBytes(dir,i){
 const f=await open(join(dir,'frame-'+String(i).padStart(2,'0')+'.json'),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>24576)throw Error('frame budget');const b=Buffer.alloc(24577);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>24576)throw Error('frame budget');return b.subarray(0,n);}finally{await f.close();}
}
export async function openCatalogSuccessorAuthority({catalog,control,minimumGeneration,initialize=false,phase=async()=>{}}){
 let observed=token(minimumGeneration),credential,busy=false,binding;
 if(typeof initialize!=='boolean'||!control||!control.key||typeof control.stream!=='string'||!ID.test(control.stream))throw Error('control configuration');
 control={...control};const current=await locate(catalog),c=current.config,ci=await identity(control.dir);
 if(control.key===c.key||control.stream===c.stream||c.locators.some(l=>l.key===control.key))throw Error('distinct control configuration');
 separate([ci,...current.ids]);const lock=join(ci[0],'.lock');
 const view=await openCatalog(c);if(view.manifest().partitions.some(p=>p.stream===control.stream))throw Error('distinct control stream');
 const layout=hash([c.stream,schema(view.manifest())]),catalogHash=hash([c.stream,c.expectedHead,view.manifest()]);
 async function locked(fn,create=false){if(busy)throw Error('authority busy');busy=true;try{
  if(!equal(await identity(ci[0]),ci))throw Error('control identity');
  const f=await open(lock,C.O_RDWR|C.O_NOFOLLOW|C.O_NONBLOCK|(create?C.O_CREAT:0),0o600);
  try{const s=await f.stat({bigint:true});if(!s.isFile()||s.nlink!==1n||(s.mode&0o077n)!==0n)throw Error('lock identity');const r=spawnSync('flock',['-n','-x','3'],{stdio:['ignore','ignore','pipe',f.fd],timeout:5000});if(r.error)throw r.error;if(r.status!==0)throw Error('authority busy or unavailable');
   const l=await lstat(lock,{bigint:true});if(!l.isFile()||l.dev!==s.dev||l.ino!==s.ino||!equal(await identity(ci[0]),ci))throw Error('lock replaced');
   const b=hash(['turing/catalog-successor-authority/v1',ci,String(s.dev),String(s.ino),layout]);if(binding&&binding!==b)throw Error('lock binding');binding=b;return await fn();
  }finally{await f.close();}
 }finally{busy=false;}}
 async function load(empty=false){const names=[];let n=0;for await(const e of await opendir(ci[0])){if(++n>256)throw Error('control inventory');if(e.name.startsWith('generation-'))names.push(e.name);}names.sort();if(names.length>LIMIT||names.some((v,i)=>v!==name(i+1)))throw Error('generation sequence');
  if(!names.length){if(observed.seq)throw Error('generation below trusted minimum');if(empty)return null;throw Error('uninitialized generation');}
  const records=[];for(const n of names)records.push(await read(join(ci[0],n)));const latest=token(records.at(-1));await verifyChain(control.key,control.stream,records,latest,LIMIT);let active;
  for(const r of records){const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));if(!Array.isArray(p)||p.length!==3||p[0]!==binding||typeof p[1]!=='string'||!SHA.test(p[1])||typeof p[2]!=='string'||!SHA.test(p[2]))throw Error('generation binding');active={generation:token(r),location:p[1],snapshot:p[2]};}
  if(!same(observed,observed.seq?records[observed.seq-1]??{}:genesis()))throw Error('generation below trusted minimum');await sync(ci[0]);observed=latest;return active;
 }
 async function publish(location,snapshot){if(observed.seq===LIMIT)throw Error('generation capacity');const r=await seal(control.key,control.stream,observed,new TextEncoder().encode(JSON.stringify([binding,location,snapshot]))),tmp=join(ci[0],'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(JSON.stringify(r));await f.sync();}finally{await f.close();}await phase('before-link');await link(tmp,join(ci[0],name(r.seq)));await phase('after-link');await sync(ci[0]);observed=token(r);await phase('after-sync');return token(r);}finally{if(made)await unlink(tmp);}}
 // Stage immutable snapshot data on local storage, not a live remote mount.
 async function syncSnapshot(s){for(const [i,id] of s.ids.entries()){let count=0;for await(const e of await opendir(id[0])){if(++count>4096)throw Error('snapshot inventory');if(!(i===0?e.name==='catalog.json':/^(?:frame-\d{2}\.json|obj-[a-f0-9]{64})$/.test(e.name)))continue;const f=await open(join(id[0],e.name),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const st=await f.stat();if(!st.isFile()||st.size<1||st.size>24576)throw Error('snapshot file budget');await f.sync();}finally{await f.close();}}await sync(id[0]);}await check(s);}
 async function verified(s){await check(s);const v=await openCatalog(s.config),m=v.manifest();if(hash([s.config.stream,schema(m)])!==layout)throw Error('catalog layout mismatch');const snapshot=hash([s.config.stream,s.config.expectedHead,m]),summary=await v.summarize();await check(s);return {v,m,snapshot,summary};}
 async function verifyExtension(a,b,d){
  for(let i=0;i<a.m.partitions.length;i++){
   const prior=a.m.partitions[i],next=b.m.partitions[i];
   if(next.head.seq<prior.head.seq)throw Error('partition head regression');
   if(next.head.seq===prior.head.seq&&!same(prior.head,next.head))throw Error('partition head fork');
   for(let j=1;j<=prior.head.seq;j++){
    const left=await frameBytes(c.locators[i].dir,j),right=await frameBytes(d.config.locators[i].dir,j);
    if(!left.equals(right))throw Error('partition history fork');
   }
  }
 }
 await locked(async()=>{if(initialize){if(observed.seq||await load(true))throw Error('already initialized');await verified(current);await syncSnapshot(current);credential=await publish(current.digest,catalogHash);}else{const requested={...observed},a=await load();if(!same(requested,a.generation)||a.location!==current.digest||a.snapshot!==catalogHash)throw Error('stale generation');await verified(current);credential=a.generation;}},initialize);
 async function guard(fn){return locked(async()=>{const a=await load();if(!same(credential,a.generation)||a.location!==current.digest||a.snapshot!==catalogHash)throw Error('stale generation');await check(current);return fn();});}
 async function handoff(destination){const d=await locate(destination);if(d.config.key!==c.key||d.config.stream!==c.stream||d.config.locators.length!==c.locators.length||d.config.locators.some((l,i)=>l.id!==c.locators[i].id||l.key!==c.locators[i].key))throw Error('destination bindings');return guard(async()=>{separate([ci,...current.ids,...d.ids]);const a=await verified(current),b=await verified(d);await verifyExtension(a,b,d);await syncSnapshot(d);const rechecked=await verified(d);if(rechecked.snapshot!==b.snapshot||!equal(rechecked.summary,b.summary))throw Error('destination changed');await verifyExtension(a,rechecked,d);return {generation:await publish(d.digest,b.snapshot),head:{...d.config.expectedHead},summary:b.summary};});}
 return Object.freeze({generation:()=>({...credential}),minimumGeneration:()=>({...observed}),summarize:()=>guard(async()=>{const r=await verified(current);return r.summary;}),query:bounds=>{const b=structuredClone(bounds);return guard(async()=>{const v=await openCatalog(c);return v.query(b);});},handoff});
}
