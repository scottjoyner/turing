// Local synthetic evidence selection authority. No original journal format changes.
import {open,link,unlink,lstat,realpath,opendir} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openEvidenceFusion} from '../depth-temporal-evidence/evidence.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
const SHA=/^[0-9a-f]{64}$/,DOMAIN='turing/temporal-selection/v1',enc=new TextEncoder();
const raw=v=>enc.encode(JSON.stringify(v)),same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function copyInput(input){const out={manifestDigest:pin(input?.manifestDigest)};for(const [k,min,max] of [['left',4096,4096],['right',4096,4096],['manifest',1,32768]]){const b=input[k];if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<min||b.length>max)throw Error('input bytes');out[k]=new Uint8Array(b);}return out;}
function pin(v){if(typeof v!=='string'||!SHA.test(v))throw Error('trusted digest');return v;}
function head(v,max=32){if(!v||!Number.isInteger(v.seq)||v.seq<0||v.seq>max||(!v.seq&&v.tag!==genesis().tag))throw Error('trusted head');return {seq:v.seq,tag:pin(v.tag)};}
const name=i=>'selection-'+String(i).padStart(2,'0')+'.json';
async function identity(p){const s=await lstat(p);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');return [await realpath(p),s.dev,s.ino];}
const inside=(a,b)=>{const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));};
async function read(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>4096)throw Error('receipt size');const b=Buffer.alloc(4097);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}const t=b.subarray(0,n).toString('utf8'),v=JSON.parse(t);if(n!==s.size||JSON.stringify({seq:v.seq,prev:v.prev,payload:v.payload,tag:v.tag})!==t)throw Error('receipt canonical');return v;}finally{await f.close();}}
function decode(r){const s=Buffer.from(r.payload,'hex').toString('utf8'),v=JSON.parse(s);if(JSON.stringify(v)!==s||!Array.isArray(v)||v.length!==9||v[0]!==DOMAIN)throw Error('receipt payload');return v;}
export async function openSelectionAuthority({authority,minimumReceipt,phase=async()=>{},...config}){
 let floor=head(minimumReceipt);
 const {key,stream}=authority;if(!key||key===config.journal.key||typeof stream!=='string'||stream===config.journal.stream||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream))throw Error('separate authority');
 const dirs=await Promise.all([authority.dir,config.dir,config.evidenceDir,config.journal.dir].map(identity));for(let i=0;i<dirs.length;i++)for(let j=i+1;j<dirs.length;j++)if(inside(dirs[i][0],dirs[j][0])||inside(dirs[j][0],dirs[i][0])||(dirs[i][1]===dirs[j][1]&&dirs[i][2]===dirs[j][2]))throw Error('distinct directories');
 const dir=dirs[0][0],journal={...config.journal,moduleBytes:new Uint8Array(config.journal.moduleBytes),dir:dirs[3][0]},fusion=await openEvidenceFusion({...config,journal,dir:dirs[1][0],evidenceDir:dirs[2][0]}),audit=await createJournal(journal);
 async function sync(){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
 let busy=false;async function guard(fn){if(busy)throw Error('selection busy');busy=true;try{for(const d of dirs){const a=await identity(d[0]);if(a.some((x,i)=>x!==d[i]))throw Error('directory identity');}return await fn();}finally{busy=false;}}
 async function load(expected,allowPending=false){
  const names=[];let count=0;for await(const e of await opendir(dir)){if(++count>128)throw Error('receipt inventory');if(e.name.startsWith('selection-')){if(!e.isFile())throw Error('receipt type');names.push(e.name);}}
  names.sort();if(names.length>32||names.some((s,i)=>s!==name(i+1)))throw Error('receipt sequence');
  const records=[];for(const n of names)records.push(await read(join(dir,n)));const actual=records.length?head(records.at(-1)):genesis();await verifyChain(key,stream,records,actual,32);
  let frame=genesis(),selected=null;for(const r of records){
   const [domain,kind,js,mh,cap,p,obj,fd,h]=decode(r);
   if(js!==journal.stream||mh!==journal.moduleHash||cap!==(journal.maxChunks??128)||!same(head(p,16),frame))throw Error('receipt journal binding');
   pin(obj);pin(fd);
   if(r.seq%2){if(kind!=='select'||h!==null||selected)throw Error('selection sequence');selected={objectDigest:obj,frameDigest:fd,parent:frame};}
   else{if(kind!=='finish'||!selected||obj!==selected.objectDigest||fd!==selected.frameDigest)throw Error('selection binding');const next=head(h,16);if(next.seq!==frame.seq+1)throw Error('frame sequence');frame=next;selected=null;}
  }
  const at=n=>n?head(records[n-1]):genesis();
  if(floor.seq>actual.seq||!same(at(floor.seq),floor))throw Error('receipt rollback');
  await sync();floor=head(actual);
  if(expected.seq>actual.seq||actual.seq>expected.seq+(allowPending?1:0)||!same(at(expected.seq),expected))throw Error('stale receipt');
  return {actual,frame,selected};
 }
 async function publish(h,kind,p,obj,fd,next){
  const r=await seal(key,stream,h,raw([DOMAIN,kind,journal.stream,journal.moduleHash,journal.maxChunks??128,p,obj,fd,next]));
  const tmp=join(dir,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(raw(r));await f.sync();}finally{await f.close();}
   await phase(kind+'-before-link');await link(tmp,join(dir,name(r.seq)));await sync();floor=head(r);await phase(kind+'-after-sync');return head(r);
  }finally{if(made)await unlink(tmp);}
 }
 await guard(()=>load(floor,true));
 async function stage(input,parent){const p=head(parent,16),i=copyInput(input);return guard(()=>fusion.stage(i,p));}
 async function select(input,parent,expectedReceipt,expectedObject){const p=head(parent,16),h=head(expectedReceipt),obj=pin(expectedObject),i=copyInput(input);return guard(async()=>{
  const s=await load(h);if(s.selected||!same(s.frame,p)||p.seq===16)throw Error('selection parent');
  await audit.recover(p);const staged=await fusion.stage(i,p);if(staged.objectDigest!==obj)throw Error('object selection mismatch');
  const receipt=await publish(h,'select',p,obj,staged.frameDigest,null);return {receipt,...staged};
 });}
 async function finish(parent,expectedReceipt,expectedObject,successor=null){const p=head(parent,16),h=head(expectedReceipt),obj=pin(expectedObject),next=successor===null?null:head(successor,16);return guard(async()=>{
  const s=await load(h),v=s.selected;if(!v||!same(s.frame,p)||v.objectDigest!==obj)throw Error('selected object mismatch');
  let result;if(next){const a=await audit.recover(p,{allowPending:true});if(!a.pending||!same(a.head,next))throw Error('explicit successor mismatch');result=await fusion.recover(obj,p);}
  else result=await fusion.commit(obj,p);
  if(result.frameDigest!==v.frameDigest||result.objectDigest!==obj||result.head.seq!==p.seq+1||(next&&!same(result.head,next)))throw Error('selected result mismatch');
  await phase('frame-acknowledged');const receipt=await publish(h,'finish',p,obj,v.frameDigest,result.head);return {...result,receipt};
 });}
 return Object.freeze({stage,select,finish,minimumReceipt:()=>({...floor}),inspect:h=>{const t=head(h);return guard(()=>load(t,true));},materialize:h=>{const p=head(h,16);return guard(()=>fusion.materialize(p));}});
}
