// Additive local evidence selection authority. Existing frame journal unchanged.
import {open,lstat,realpath,opendir,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {openEvidenceFusion} from '../depth-temporal-evidence/evidence.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
const SHA=/^[a-f0-9]{64}$/,ID=/^[A-Za-z0-9_-]{1,64}$/,enc=new TextEncoder(),MAX=32;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function pin(v){if(typeof v!=='string'||!SHA.test(v))throw Error('trusted digest');return v;}
function copy(v,min,max){if(!(v instanceof Uint8Array)||!(v.buffer instanceof ArrayBuffer)||v.length<min||v.length>max)throw Error('byte budget');return new Uint8Array(v);}
function token(v,max=MAX){if(!v||!Number.isInteger(v.seq)||v.seq<0||v.seq>max)throw Error('trusted token');const h={seq:v.seq,tag:pin(v.tag)};if(!h.seq&&!same(h,genesis()))throw Error('trusted genesis');return h;}
const name=n=>'selection-'+String(n).padStart(2,'0')+'.json';
async function identity(p){const s=await lstat(p,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return [await realpath(p),String(s.dev),String(s.ino)];}
const inside=(a,b)=>{const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));};
async function sync(p){const f=await open(p,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(p){const f=await open(p,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>4096)throw Error('selection size');const b=Buffer.alloc(4097);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>4096)throw Error('selection size');const raw=b.subarray(0,n).toString('utf8'),r=JSON.parse(raw);if(JSON.stringify({seq:r.seq,prev:r.prev,payload:r.payload,tag:r.tag})!==raw)throw Error('selection canonical');return r;}finally{await f.close();}}
export async function openSelectionAuthority({control,minimumSelection,initialize=false,phase=async()=>{},...config}){
 let observed=token(minimumSelection),busy=false,binding;
 if(typeof initialize!=='boolean'||!control?.key||!ID.test(control.stream??'')||control.key===config.journal.key||control.stream===config.journal.stream)throw Error('distinct control configuration');
 control={...control};const ids=await Promise.all([control.dir,config.evidenceDir,config.journal.dir,config.dir].map(identity));
 for(let i=0;i<ids.length;i++)for(let k=i+1;k<ids.length;k++)if(inside(ids[i][0],ids[k][0])||inside(ids[k][0],ids[i][0])||eq(ids[i].slice(1),ids[k].slice(1)))throw Error('distinct directories');
 const [ci,e,j,c]=ids,lock=join(ci[0],'.lock');
 config={...config,evidenceDir:e[0],dir:c[0],journal:{...config.journal,dir:j[0],moduleBytes:copy(config.journal.moduleBytes,8,65536)}};
 const store=await openEvidenceFusion(config),journal=await createJournal(config.journal);
 async function check(){for(const id of ids)if(!eq(await identity(id[0]),id))throw Error('storage identity changed');}
 async function locked(fn,create=false){if(busy)throw Error('selection busy');busy=true;try{await check();const f=await open(lock,C.O_RDWR|C.O_NOFOLLOW|C.O_NONBLOCK|(create?C.O_CREAT:0),0o600);
  try{const s=await f.stat({bigint:true});if(!s.isFile()||s.nlink!==1n||(s.mode&0o077n)!==0n)throw Error('lock identity');
   const r=spawnSync('flock',['-n','-x','3'],{stdio:['ignore','ignore','pipe',f.fd],timeout:5000});if(r.error)throw r.error;if(r.status!==0)throw Error('selection busy or unavailable');
   const l=await lstat(lock,{bigint:true});if(!l.isFile()||l.dev!==s.dev||l.ino!==s.ino)throw Error('lock replaced');await check();
   const b=hash(['turing/selection-authority/v1',ids,String(s.dev),String(s.ino),config.journal.stream,config.journal.moduleHash,config.journal.maxChunks??128]);if(binding&&binding!==b)throw Error('lock binding');binding=b;return await fn();
  }finally{await f.close();}
 }finally{busy=false;}}
 async function load(){
  const names=[];let n=0;for await(const x of await opendir(ci[0])){if(++n>128)throw Error('selection inventory');if(x.name.startsWith('selection-'))names.push(x.name);}
  names.sort();if(names.length>MAX||names.some((x,i)=>x!==name(i+1)))throw Error('selection sequence');
  const records=[];for(const n of names)records.push(await read(join(ci[0],n)));
  const latest=records.length?token(records.at(-1)):genesis();
  await verifyChain(control.key,control.stream,records,latest,MAX);
  if(!same(observed,observed.seq?records[observed.seq-1]??{}:genesis()))throw Error('selection below trusted minimum');
  let frame=genesis(),pending=null,completed=null;
  for(const r of records){
   const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));
   if(!Array.isArray(p)||p[0]!==binding)throw Error('selection binding');
   if(p[1]==='intent'){
    if(p.length!==5||pending||frame.seq===16||!same(token(p[2],16),frame))throw Error('intent sequence');
    pending={parent:token(p[2],16),objectDigest:pin(p[3]),frameDigest:pin(p[4]),intent:token(r)};
   }else if(p[1]==='complete'){
    if(p.length!==6||!pending||p[2]!==pending.objectDigest||p[3]!==pending.frameDigest)throw Error('completion binding');
    const h=token(p[4],16);if(h.seq!==frame.seq+1)throw Error('completion sequence');
    completed={...pending,head:h,stateHash:pin(p[5]),completion:token(r)};frame=h;pending=null;
   }else throw Error('selection type');
  }
  await sync(ci[0]);observed=latest;
  return {selection:latest,frame,pending,completed};
 }
 async function publish(payload,kind){
  if(observed.seq===MAX)throw Error('selection capacity');
  const r=await seal(control.key,control.stream,observed,enc.encode(JSON.stringify([binding,...payload]))),tmp=join(ci[0],'.pending-'+randomUUID());
  let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(JSON.stringify(r));await f.sync();}finally{await f.close();}
   await phase(kind+'-before-link');await link(tmp,join(ci[0],name(r.seq)));await phase(kind+'-after-link');await sync(ci[0]);observed=token(r);await phase(kind+'-after-sync');return token(r);
  }finally{if(made)await unlink(tmp);}
 }
 function requireToken(a,h){if(!same(a.selection,h))throw Error('stale selection token');}
 async function validateFrame(a){
  const r=await journal.recover(a.frame,{allowPending:!!a.pending});
  if(a.completed&&!r.pending&&r.state.stateHash!==a.completed.stateHash)throw Error('completed state binding');
  return r;
 }
 await locked(async()=>{const a=await load();if(initialize&&a.selection.seq)throw Error('already initialized');await validateFrame(a);if(initialize)await store.materialize(genesis());},initialize);
 async function inspect(){return locked(async()=>{const a=await load(),r=await validateFrame(a);return {...a,journalPending:r.pending};});}
 async function select(input,expectedSelection,expectedFrame){
  const h=token(expectedSelection),f=token(expectedFrame,16);
  // Snapshot caller bytes before any asynchronous lock operation.
  const i={left:copy(input.left,4096,4096),right:copy(input.right,4096,4096),manifest:copy(input.manifest,1,32768),manifestDigest:pin(input.manifestDigest)};
  return locked(async()=>{const a=await load();requireToken(a,h);if(a.pending||!same(a.frame,f)||f.seq===16)throw Error('selection pending or frame mismatch');await validateFrame(a);
   const p=await store.stage(i,f),intent=await publish(['intent',f,p.objectDigest,p.frameDigest],'intent');
   return {...p,intent};
  });
 }
 async function finish(id,expectedIntent,recovery){
  id=pin(id);const h=token(expectedIntent);
  return locked(async()=>{const a=await load();requireToken(a,h);
   const p=a.pending;if(!p||p.objectDigest!==id)throw Error('selected object mismatch');
   const r=recovery?await store.recover(id,p.parent):await store.commit(id,p.parent);
   if(recovery&&r.status==='STAGED_ONLY')return {...r,intent:h};
   if(r.objectDigest!==id||r.frameDigest!==p.frameDigest||r.head.seq!==p.parent.seq+1)throw Error('selected frame mismatch');
   const completion=await publish(['complete',id,p.frameDigest,r.head,r.state.stateHash],'completion');
   return {...r,intent:h,completion};
  });
 }
 return Object.freeze({inspect,select,commit:(id,h)=>finish(id,h,false),recover:(id,h)=>finish(id,h,true),minimumSelection:()=>({...observed})});
}
