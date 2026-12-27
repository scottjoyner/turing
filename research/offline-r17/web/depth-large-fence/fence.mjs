import {open,lstat,realpath,opendir,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {openHybrid} from '../depth-large-hybrid/hybrid.mjs';
const LIMIT=32, SHA=/^[0-9a-f]{64}$/, ID=/^[A-Za-z0-9_-]{1,64}$/;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const name=n=>'generation-'+String(n).padStart(2,'0')+'.json';
function head(h,max=LIMIT){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>max||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&!same(h,genesis())))throw Error('trusted token');return {seq:h.seq,tag:h.tag};}
async function identity(p){const s=await lstat(p,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return [await realpath(p),String(s.dev),String(s.ino)];}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
function separate(ids){for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)if(inside(ids[i][0],ids[j][0])||inside(ids[j][0],ids[i][0])||equal(ids[i].slice(1),ids[j].slice(1)))throw Error('distinct directories');}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(path,max){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>max)throw Error('record budget');const b=Buffer.alloc(max+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>max)throw Error('record budget');return b.subarray(0,n).toString('utf8');}finally{await f.close();}}
// Private local directories, cooperative callers, independent external tokens.
export async function openFencedStore({journal,checkpointDir,control,minimumHead,minimumGeneration,initialize=false,phase=async()=>{}}){
 let floor=head(minimumHead,16),observed=head(minimumGeneration),token,busy=false,cache=null;
 if(!journal||!control||typeof control.stream!=='string'||!ID.test(control.stream)||control.stream===journal.stream||!control.key||control.key===journal.key||typeof initialize!=='boolean')throw Error('distinct control configuration');
 if(!(journal.moduleBytes instanceof Uint8Array)||!(journal.moduleBytes.buffer instanceof ArrayBuffer)||journal.moduleBytes.length<8||journal.moduleBytes.length>65536)throw Error('module bytes');
 journal={...journal,moduleBytes:new Uint8Array(journal.moduleBytes)};control={...control};
 const ci=await identity(control.dir),ji=await identity(journal.dir),di=await identity(checkpointDir);separate([ci,ji,di]);journal.dir=ji[0];
 const lock=join(ci[0],'.lock'),pair=hash([ji,di]);let binding;
 const audit=await createJournal(journal),store=await createStore({journal,dir:di[0]});
 async function locked(fn,create=false){if(busy)throw Error('fence busy');busy=true;try{
  if(!equal(await identity(ci[0]),ci))throw Error('control identity');
  const f=await open(lock,C.O_RDWR|C.O_NOFOLLOW|C.O_NONBLOCK|(create?C.O_CREAT:0),0o600);
  try{const s=await f.stat({bigint:true});if(!s.isFile()||s.nlink!==1n||(s.mode&0o077n)!==0n)throw Error('lock identity');
   const r=spawnSync('flock',['-n','-x','3'],{stdio:['ignore','ignore','pipe',f.fd],timeout:5000});if(r.error)throw r.error;if(r.status!==0)throw Error('fence busy or unavailable');
   const l=await lstat(lock,{bigint:true});if(!l.isFile()||l.dev!==s.dev||l.ino!==s.ino||!equal(await identity(ci[0]),ci))throw Error('lock replaced');
   const b=hash(['turing/large-store-fence/v1',ci,String(s.dev),String(s.ino),journal.stream,journal.moduleHash,journal.maxChunks??128]);
   if(binding&&binding!==b)throw Error('lock binding');binding=b;return await fn();
  }finally{await f.close();}
 }finally{busy=false;}}
 async function load(empty=false){const names=[];let n=0;for await(const e of await opendir(ci[0])){if(++n>256)throw Error('control inventory');if(e.name.startsWith('generation-'))names.push(e.name);}names.sort();
  if(names.length>LIMIT||names.some((v,i)=>v!==name(i+1)))throw Error('generation sequence');
  if(!names.length){if(observed.seq)throw Error('generation below trusted minimum');if(empty)return null;throw Error('uninitialized generation');}
  const records=[];for(const n of names){const raw=await read(join(ci[0],n),4096),r=JSON.parse(raw);if(JSON.stringify({seq:r.seq,prev:r.prev,payload:r.payload,tag:r.tag})!==raw)throw Error('generation canonical');records.push(r);}
  const latest=head(records.at(-1));await verifyChain(control.key,control.stream,records,latest,LIMIT);let active,prevHead=genesis();
  for(const r of records){const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));if(!Array.isArray(p)||p.length!==3||p[0]!==binding||typeof p[1]!=='string'||!SHA.test(p[1]))throw Error('generation binding');const h=head(p[2],16);if(h.seq<prevHead.seq||(h.seq===prevHead.seq&&!same(h,prevHead)))throw Error('handoff order');prevHead=h;active={token:head(r),pair:p[1],head:h};}
  if(!same(observed,observed.seq?records[observed.seq-1]??{}:genesis()))throw Error('generation below trusted minimum');await sync(ci[0]);observed=latest;return active;
 }
 async function publish(pairHash,h){if(observed.seq===LIMIT)throw Error('generation capacity');const r=await seal(control.key,control.stream,observed,new TextEncoder().encode(JSON.stringify([binding,pairHash,h]))),tmp=join(ci[0],'.pending-'+randomUUID());let made=false;
  try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(JSON.stringify(r));await f.sync();}finally{await f.close();}await phase('before-link');await link(tmp,join(ci[0],name(r.seq)));await phase('after-link');await sync(ci[0]);observed=head(r);await phase('after-sync');return head(r);}finally{if(made)await unlink(tmp);}
 }
 async function pairCheck(){if(!equal(await identity(ji[0]),ji)||!equal(await identity(di[0]),di))throw Error('storage identity');}
 // Full authenticated replay has already verified all frame records. The prefix
 // check reads the corresponding record under the same cooperative lock.
 async function prefix(h){if(h.seq>floor.seq)throw Error('head below handoff');if(h.seq===floor.seq){if(!same(h,floor))throw Error('handoff head mismatch');return;}if(h.seq){const r=JSON.parse(await read(join(ji[0],'frame-'+String(h.seq).padStart(2,'0')+'.json'),24576)).record;if(!same(h,r))throw Error('handoff prefix mismatch');}}
 await locked(async()=>{await pairCheck();if(initialize){if(observed.seq||await load(true))throw Error('already initialized');await audit.recover(floor);await store.materialize(floor);token=await publish(pair,floor);}
  else{const requested={...observed},a=await load();if(!same(requested,a.token)||a.pair!==pair)throw Error('stale generation');await audit.recover(floor,{allowPending:true});await prefix(a.head);token=a.token;}
 },initialize);
 async function guard(fn){return locked(async()=>{const a=await load();if(!same(token,a.token)||a.pair!==pair)throw Error('stale generation');await pairCheck();return fn();});}
 function expected(h){const e=head(h,16);if(!same(e,floor))throw Error('stale journal head');return e;}
 async function append(input,digest,h){const e=head(h,16);if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<100||input.length>16480)throw Error('frame bytes');const b=new Uint8Array(input);return guard(async()=>{expected(e);const out=await store.append(b,digest,e);floor=head(out.head,16);cache=null;return out;});}
 async function adopt(h,successor){const e=head(h,16),s=head(successor,16);return guard(async()=>{expected(e);const r=await audit.recover(e,{allowPending:true});if(!r.pending||!same(r.head,s))throw Error('pending successor mismatch');const out=await store.materialize(s);floor=s;cache=null;return out;});}
 async function handoff({journalDir,checkpointDir},h){const e=head(h,16);return guard(async()=>{expected(e);const targetJ=await identity(journalDir),targetC=await identity(checkpointDir);separate([ci,ji,di,targetJ,targetC]);
  const source=await audit.exportCheckpoint(e),targetJournal={...journal,dir:targetJ[0]},targetAudit=await createJournal(targetJournal),next=await targetAudit.exportCheckpoint(e);
  if(!equal(source.state,next.state)||!Buffer.from(source.bytes).equals(Buffer.from(next.bytes)))throw Error('handoff state mismatch');
  // The caller may have staged a destination copy without syncing its data.
  for(let i=1;i<=e.seq;i++){const f=await open(join(targetJ[0],'frame-'+String(i).padStart(2,'0')+'.json'),C.O_RDONLY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
  await sync(targetJ[0]);
  const destination=await createStore({journal:targetJournal,dir:targetC[0]});await destination.materialize(e);
  if(!equal(await identity(targetJ[0]),targetJ)||!equal(await identity(targetC[0]),targetC))throw Error('destination identity');
  const generation=await publish(hash([targetJ,targetC]),e);cache=null;return {generation,head:e};
 });}
 // Authenticate the exact live checkpoint under the cooperative fence for every
 // query. Cached numerical tables are only reused for the same verified token/head/state.
 // Capture an exact immutable numerical snapshot while the fence is held.
 async function openReductionView(h,g,{maxCacheBytes=1009236}={}){
  const e=head(h,16),t=head(g);
  if(!Number.isInteger(maxCacheBytes)||maxCacheBytes<0||maxCacheBytes>1009236)throw Error('prefix cache budget');
  return guard(async()=>{expected(e);if(!same(t,token))throw Error('stale requested generation');
   const cp=await store.checkpoint(e),engine=await openHybrid(journal,cp.bytes,e,{maxCacheBytes}),s=engine.summary();
   if(!same(s.head,e)||s.state.stateHash!==cp.state.stateHash)throw Error('cache binding');
   return Object.freeze({summary:()=>({...engine.summary(),generation:{...t}}),reduce:engine.reduce});
  });
 }
 async function reduceRegion(region,h,g){
  const e=head(h,16),t=head(g),{min,max,maxReads=65536}=region??{};
  const bound=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
  if(!bound(min)||!bound(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(maxReads)||maxReads<1||maxReads>65536)throw Error('region bounds');
  const q={min:[...min],max:[...max],maxReads};
  return guard(async()=>{
   expected(e);if(!same(t,token))throw Error('stale requested generation');
   const cp=await store.checkpoint(e);
   const hit=!!cache&&same(cache.head,e)&&same(cache.generation,t)&&cache.stateHash===cp.state.stateHash;
   if(!hit){
    cache=null;const engine=await openHybrid(journal,cp.bytes,e),s=engine.summary();
    if(!same(s.head,e)||s.state.stateHash!==cp.state.stateHash)throw Error('cache binding');
    cache={head:{...e},generation:{...t},stateHash:s.state.stateHash,engine};
   }
   return {...cache.engine.reduce(q),generation:{...t},cacheHit:hit};
  });
 }
 return Object.freeze({generation:()=>({...token}),minimumGeneration:()=>({...observed}),minimumHead:()=>({...floor}),append,adopt,handoff,reduceRegion,openReductionView,inspectPending:()=>guard(()=>audit.recover(floor,{allowPending:true})),recover:()=>guard(()=>store.recover(floor)),materialize:()=>guard(()=>store.materialize(floor)),view:()=>guard(()=>store.view(floor))});
}
