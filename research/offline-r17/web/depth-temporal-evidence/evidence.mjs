// Local, single-writer, synthetic evidence reconciliation. Journal remains authoritative.
import {open,link,unlink,lstat,realpath,readdir} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {prepareFrame} from '../depth-temporal-fusion/fusion.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis,verifyChain} from '../poc009/chain.mjs';
const enc=new TextEncoder(),SHA=/^[a-f0-9]{64}$/,MAX=65536;
const serial=v=>enc.encode(JSON.stringify(v)),same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function pin(v){if(typeof v!=='string'||!SHA.test(v))throw Error('trusted digest');return v;}
function head(v){if(!v||!Number.isInteger(v.seq)||v.seq<0||v.seq>16)throw Error('trusted head');const h={seq:v.seq,tag:pin(v.tag)};if(!h.seq&&!same(h,genesis()))throw Error('trusted genesis');return h;}
function copy(v,min,max){if(!(v instanceof Uint8Array)||!(v.buffer instanceof ArrayBuffer)||v.length<min||v.length>max)throw Error('byte budget');return new Uint8Array(v);}
function canonical(raw){const s=new TextDecoder('utf-8',{fatal:true}).decode(raw),v=JSON.parse(s);if(JSON.stringify(v)!==s)throw Error('noncanonical JSON or duplicate key');return v;}
const inside=(a,b)=>{const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));};
async function identity(path){const s=await lstat(path);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');return {path:await realpath(path),dev:s.dev,ino:s.ino};}
async function check(d){const s=await lstat(d.path);if(!s.isDirectory()||(s.mode&0o077)!==0||s.dev!==d.dev||s.ino!==d.ino)throw Error('directory identity changed');}
async function sync(d){await check(d);const f=await open(d.path,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(d,name,limit=MAX){
 await check(d);const f=await open(join(d.path,name),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>limit)throw Error('object budget');const b=Buffer.alloc(limit+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}const t=await f.stat();if(n!==s.size||n>limit||t.size!==s.size||t.mtimeMs!==s.mtimeMs||t.ctimeMs!==s.ctimeMs)throw Error('object changed');return new Uint8Array(b.subarray(0,n));}finally{await f.close();}
}
function objectName(d){return 'estimate-'+pin(d)+'.json';}
async function publish(d,name,b,phase){
 if(b.length>MAX)throw Error('object budget');
 const tmp=join(d.path,'.pending-'+randomUUID());let made=false;
 try{
  const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(b);await f.sync();}finally{await f.close();}
  await phase('evidence-before-link');
  try{await link(tmp,join(d.path,name));}catch(e){if(e.code!=='EEXIST')throw e;const old=await read(d,name);if(!Buffer.from(old).equals(Buffer.from(b)))throw Error('evidence conflict');}
  await phase('evidence-after-link');await sync(d);await phase('evidence-after-sync');
 }finally{if(made)await unlink(tmp);}
}
async function bundle(input,parent){
 const left=copy(input.left,4096,4096),right=copy(input.right,4096,4096),manifest=copy(input.manifest,1,32768),manifestDigest=pin(input.manifestDigest);
 canonical(manifest); // deliberately restrict this new adapter to exact JSON.stringify bytes
 const p=await prepareFrame({left,right,manifest,manifestDigest},parent);
 const b=serial({version:'turing/synthetic-estimate-object/v1',manifest:Buffer.from(manifest).toString('base64'),manifestDigest,left:Buffer.from(left).toString('base64'),right:Buffer.from(right).toString('base64'),evidence:p.evidence,evidenceDigest:p.evidenceDigest});
 if(b.length>MAX)throw Error('object budget');
 return {...p,objectBytes:b,objectDigest:await digest(b)};
}
async function decodeObject(raw,expected,parent){
 if(await digest(raw)!==pin(expected))throw Error('evidence object digest');
 const v=canonical(raw);
 if(v.version!=='turing/synthetic-estimate-object/v1'||typeof v.manifest!=='string'||typeof v.left!=='string'||typeof v.right!=='string')throw Error('evidence object format');
 const p=await bundle({manifest:new Uint8Array(Buffer.from(v.manifest,'base64')),manifestDigest:v.manifestDigest,left:new Uint8Array(Buffer.from(v.left,'base64')),right:new Uint8Array(Buffer.from(v.right,'base64'))},parent);
 if(!Buffer.from(raw).equals(Buffer.from(p.objectBytes)))throw Error('evidence reproduction mismatch');
 return p;
}
export async function openEvidenceFusion({evidenceDir,phase=async()=>{},...config}){
 const e=await identity(evidenceDir),j=await identity(config.journal.dir),c=await identity(config.dir);
 const dirs=[e,j,c];for(let i=0;i<dirs.length;i++)for(let k=i+1;k<dirs.length;k++)if(inside(dirs[i].path,dirs[k].path)||inside(dirs[k].path,dirs[i].path)||(dirs[i].dev===dirs[k].dev&&dirs[i].ino===dirs[k].ino))throw Error('distinct directories');
 config={...config,dir:c.path,journal:{...config.journal,dir:j.path,moduleBytes:copy(config.journal.moduleBytes,8,65536)}};
 const store=await createStore(config),journal=await createJournal(config.journal);
 let busy=false;async function exclusive(fn){if(busy)throw Error('evidence busy');busy=true;try{for(const d of dirs)await check(d);return await fn();}finally{busy=false;}}
 async function load(expected,parent){return decodeObject(await read(e,objectName(expected)),expected,parent);}
 async function reconcile(parent,current,p){
  const records=[],frames=[];for(let i=1;i<=current.seq;i++){
   const raw=await read(j,'frame-'+String(i).padStart(2,'0')+'.json',24576),v=canonical(raw);
   records.push(v.record);frames.push(Buffer.from(v.frame,'base64'));
  }
  await verifyChain(config.journal.key,config.journal.stream,records,current,16);
  if(current.seq!==parent.seq+1||!same(parent.seq?records[parent.seq-1]:genesis(),parent))throw Error('parent history mismatch');
  const r=records.at(-1),payload=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));
  if(!Buffer.from(p.frame).equals(frames.at(-1))||!Array.isArray(payload)||payload.length!==6||payload[0]!=='turing/large-chunk-journal/v1'||payload[1]!==config.journal.moduleHash||payload[2]!==(config.journal.maxChunks??128)||payload[3]!==p.frameDigest||payload[4]!==current.seq)throw Error('journal frame evidence mismatch');
  const view=await store.view(current),state=view.snapshot();
  if(state.stateHash!==payload[5])throw Error('journal state evidence mismatch');
  return {head:current,state,objectDigest:p.objectDigest,evidenceDigest:p.evidenceDigest,frameDigest:p.frameDigest};
 }
 async function stage(input,expectedHead){
  const parent=head(expectedHead),p=await bundle(input,parent);
  return exclusive(async()=>{if((await readdir(e.path)).length>=128)throw Error('evidence inventory capacity');await publish(e,objectName(p.objectDigest),p.objectBytes,phase);return {objectDigest:p.objectDigest,frameDigest:p.frameDigest,evidenceDigest:p.evidenceDigest,parent};});
 }
 async function commit(expectedObject,expectedHead){
  const parent=head(expectedHead),id=pin(expectedObject);
  return exclusive(async()=>{const p=await load(id,parent);await sync(e);const r=await store.append(p.frame,p.frameDigest,parent);await phase('frame-acknowledged');return {...await reconcile(parent,r.head,p),projectedSamples:r.projectedSamples};});
 }
 // Explicitly reconcile only a caller-pinned object and one successor. Never adopt
 // an arbitrary pending frame. Full replay is used only for pending recovery.
 async function recover(expectedObject,expectedHead){
  const parent=head(expectedHead),id=pin(expectedObject);
  return exclusive(async()=>{
   const p=await load(id,parent),r=await journal.recover(parent,{allowPending:true});
   if(!r.pending)return {status:'STAGED_ONLY',parent,objectDigest:id};
   // Check exact authenticated frame BEFORE creating any derived checkpoint.
   const raw=await read(j,'frame-'+String(r.head.seq).padStart(2,'0')+'.json',24576),v=canonical(raw);
   if(!Buffer.from(p.frame).equals(Buffer.from(v.frame,'base64'))||v.record.tag!==r.head.tag)throw Error('pending frame evidence mismatch');
   await store.materialize(r.head);
   return {status:'RECONCILED',...await reconcile(parent,r.head,p)};
  });
 }
 return Object.freeze({stage,commit,recover,materialize:store.materialize});
}
