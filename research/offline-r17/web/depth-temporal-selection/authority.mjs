import {encodeMesh} from '../selected-browser/artifact.mjs';
// Additive local evidence selection authority. Existing frame journal unchanged.
import {open,lstat,realpath,opendir,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
import {openEvidenceFusion} from '../depth-temporal-evidence/evidence.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {publishLargeCatalog,openLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {openCatalogMesh,meshFromSurface} from '../depth-catalog-mesh/mesh.mjs';
import {surfaceFromView} from '../depth-catalog-geometry/surface.mjs';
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
 const store=await openEvidenceFusion(config),journal=await createJournal(config.journal),checkpoints=await createStore(config);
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
  let frame=genesis(),pending=null,completed=null;const history=[];
  for(const r of records){
   const p=JSON.parse(Buffer.from(r.payload,'hex').toString('utf8'));
   if(!Array.isArray(p)||p[0]!==binding)throw Error('selection binding');
   if(p[1]==='intent'){
    if(p.length!==5||pending||frame.seq===16||!same(token(p[2],16),frame))throw Error('intent sequence');
    pending={parent:token(p[2],16),objectDigest:pin(p[3]),frameDigest:pin(p[4]),intent:token(r)};
   }else if(p[1]==='complete'){
    if(p.length!==6||!pending||p[2]!==pending.objectDigest||p[3]!==pending.frameDigest)throw Error('completion binding');
    const h=token(p[4],16);if(h.seq!==frame.seq+1)throw Error('completion sequence');
    completed={...pending,head:h,stateHash:pin(p[5]),completion:token(r)};frame=h;history.push(completed);pending=null;
   }else throw Error('selection type');
  }
  await sync(ci[0]);observed=latest;
  return {selection:latest,frame,pending,completed,history};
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
 // The current live partition is quiescent under the same cooperative writer lock.
 // Catalog receipts are immutable, but their live locators become stale on advance.
 async function bytesAt(dir,name,max){
  const f=await open(join(dir,name),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
  try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>max)throw Error('consumer object budget');const b=Buffer.alloc(max+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}const t=await f.stat();if(n!==s.size||n>max||t.size!==s.size||t.mtimeMs!==s.mtimeMs||t.ctimeMs!==s.ctimeMs)throw Error('consumer object changed');return b.subarray(0,n);}finally{await f.close();}
 }
 async function completedSnapshot(h,f){
  const a=await load();requireToken(a,h);
  if(a.pending||!a.completed||!same(a.frame,f))throw Error('completed selection required');
  const v=await checkpoints.view(f),state=v.snapshot();
  if(state.stateHash!==a.completed.stateHash)throw Error('completed state binding');
  let evidenceBytes=0,journalBytes=0;
  for(const r of a.history){
   const b=await bytesAt(e[0],'estimate-'+r.objectDigest+'.json',65536);
   if(createHash('sha256').update(b).digest('hex')!==r.objectDigest)throw Error('selected evidence digest');
   evidenceBytes+=b.length;
   const raw=await bytesAt(j[0],'frame-'+String(r.head.seq).padStart(2,'0')+'.json',24576);
   const entry=JSON.parse(raw.toString('utf8')),payload=JSON.parse(Buffer.from(entry.record.payload,'hex').toString('utf8'));
   // The exact checkpoint view above authenticates the complete frame journal.
   if(!same(entry.record,r.head)||entry.record.prev!==r.parent.tag||payload[3]!==r.frameDigest||payload[5]!==r.stateHash)throw Error('selected history binding');
   journalBytes+=raw.length;
  }
  return {a,state,view:v,work:{selectedObjects:a.history.length,evidenceBytes,journalBytes,admissionProjectedSamples:v.metrics().projectedSamples,estimatorExecutions:0}};
 }
 function catalogInput(v){
  if(!v?.key||v.key===control.key||v.key===config.journal.key||typeof v.dir!=='string'||typeof v.stream!=='string'||!ID.test(v.stream)||v.stream===control.stream||v.stream===config.journal.stream)throw Error('distinct catalog configuration');
  return {dir:v.dir,key:v.key,stream:v.stream};
 }
 async function catalogConfig(spec,f,state){
  const id=await identity(spec.dir);
  for(const x of ids)if(inside(x[0],id[0])||inside(id[0],x[0])||eq(x.slice(1),id.slice(1)))throw Error('distinct catalog directory');
  const partition={id:'temporal',tile:[0,0,0],stream:config.journal.stream,moduleHash:config.journal.moduleHash,maxChunks:config.journal.maxChunks??128,head:f};
  const locator={id:'temporal',dir:j[0],checkpointDir:c[0],key:config.journal.key,moduleBytes:config.journal.moduleBytes};
  return {id,partition,options:{...spec,dir:id[0],cell:state.cell,partitions:[partition],locators:[locator]}};
 }
 async function publishCatalog(spec,selection,frame){
  const cfg=catalogInput(spec),h=token(selection),f=token(frame,16);
  return locked(async()=>{const r=await completedSnapshot(h,f),d=await catalogConfig(cfg,f,r.state);
   const catalogHead=await publishLargeCatalog(d.options);
   if(!eq(await identity(d.id[0]),d.id))throw Error('catalog identity changed');await check();
   return {selection:h,frame:f,catalogHead,stateHash:r.state.stateHash,objectDigest:r.a.completed.objectDigest,work:r.work};
  });
 }
 function meshBounds(bounds){
  const valid=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-2176&&v[i]<=2176);
  if(!bounds||!valid(bounds.min)||!valid(bounds.max)||bounds.min.some((v,i)=>v>=bounds.max[i]))throw Error('mesh bounds');
  return {min:[...bounds.min],max:[...bounds.max],tileLimit:bounds.tileLimit,faceLimit:bounds.faceLimit,vertexLimit:bounds.vertexLimit};
 }
 async function withMesh(spec,selection,frame,catalogHead,strategy,consume){
  const cfg=catalogInput(spec),h=token(selection),f=token(frame,16),ch=token(catalogHead,1);
  if(ch.seq!==1)throw Error('catalog receipt');
  if(strategy!=='baseline'&&strategy!=='reuse')throw Error('mesh strategy');
  return locked(async()=>{const r=await completedSnapshot(h,f),d=await catalogConfig(cfg,f,r.state),options={...d.options,expectedHead:ch};
   const catalog=await openLargeCatalog(options),m=catalog.manifest();
   if(m.cell!==r.state.cell||!eq(m.partitions,[d.partition]))throw Error('catalog selection mismatch');
   let engine;
   if(strategy==='baseline')engine=await openCatalogMesh(options);
   else{
    const local={manifest:()=>structuredClone(m),query:async({min,max,limit})=>{
     const lo=min.map(x=>Math.max(-128,x)),hi=max.map(x=>Math.min(128,x));
     if(lo.some((x,i)=>x>=hi[i]))return {head:{...ch},voxels:[],verifiedPartitions:0,scannedChunks:0,scannedCounters:0,projectedSamples:0};
     const q=r.view.query({min:lo,max:hi,limit});
     return {head:{...ch},voxels:q.voxels,verifiedPartitions:0,scannedChunks:q.scannedChunks,scannedCounters:q.scannedCounters,projectedSamples:0};
    }};
    engine=meshFromSurface(surfaceFromView(local),ch);
   }
   const result=await consume(async b=>({...await engine.mesh(b),selection:h,frame:f,stateHash:r.state.stateHash,objectDigest:r.a.completed.objectDigest,admission:r.work,...(strategy==='reuse'?{reuse:{scope:'single-lock-operation',admissionRestorations:1,additionalMeshRestorations:0}}:{})}),r.work);
   if(!eq(await identity(d.id[0]),d.id))throw Error('catalog identity changed');await check();
   return result;
  });
 }
 async function mesh(spec,selection,frame,catalogHead,bounds){
  const b=meshBounds(bounds);
  return withMesh(spec,selection,frame,catalogHead,bounds.strategy??'baseline',read=>read(b));
 }
 // All regions are produced from a single authenticated view, under the existing
 // writer lock. No partial batch escapes. Artifact digests remain historical pins.
 async function meshRegionBatch(spec,selection,frame,catalogHead,regions){
  if(!Array.isArray(regions)||regions.length<1||regions.length>8)throw Error('region batch capacity');
  const seen=new Set(),requests=regions.map(r=>{
   if(typeof r?.id!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(r.id)||seen.has(r.id))throw Error('region id');
   seen.add(r.id);return {id:r.id,b:meshBounds(r)};
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  let tiles=0;for(let i=0;i<requests.length;i++){
   const a=requests[i].b;tiles+=a.max.reduce((n,v,k)=>n*(Math.floor((v-1)/8)-Math.floor(a.min[k]/8)+1),1);
   for(let j=0;j<i;j++){const b=requests[j].b;if(a.min.every((v,k)=>v<b.max[k]&&b.min[k]<a.max[k]))throw Error('overlapping regions');}
  }
  if(tiles>128)throw Error('batch tile capacity');
  return withMesh(spec,selection,frame,catalogHead,'reuse',async(read,admission)=>{
   const partitions=[],artifacts=[];let bytes=0,faces=0,vertices=0;
   for(const {id,b} of requests){
    const m=await read(b);faces+=m.metrics.faces;vertices+=m.metrics.vertices;
    if(faces>32768||vertices>65536)throw Error('batch geometry capacity');
    const artifact=await encodeMesh(m,b);bytes+=artifact.bytes.byteLength;
    if(bytes>1500000)throw Error('batch byte capacity');
    partitions.push({id,bytes:artifact.bytes.byteLength,pin:artifact.pin});artifacts.push({id,bytes:artifact.bytes});
   }
   const manifest={version:1,id:hash({version:1,partitions}),partitions};
   return {manifest,artifacts,work:{...admission,admissionRestorations:1,regions:requests.length,tiles,bytes,faces,vertices}};
  });
 }
 return Object.freeze({inspect,select,commit:(id,h)=>finish(id,h,false),recover:(id,h)=>finish(id,h,true),publishCatalog,mesh,meshRegionBatch,meshArtifact:async(spec,h,f,ch,b)=>{const bounds={...b,min:[...b.min],max:[...b.max]};return encodeMesh(await mesh(spec,h,f,ch,bounds),bounds);},minimumSelection:()=>({...observed})});
}
