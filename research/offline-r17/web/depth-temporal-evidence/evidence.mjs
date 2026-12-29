import {open,link,unlink,lstat,realpath,opendir} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {prepareFrame} from '../depth-temporal-fusion/fusion.mjs';
import {createStore} from '../depth-large-store/store.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis,seal} from '../poc009/chain.mjs';
const SHA=/^[a-f0-9]{64}$/,MAX=32768,enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const raw=v=>enc.encode(JSON.stringify(v)),same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function pin(v){if(typeof v!=='string'||!SHA.test(v))throw Error('trusted digest');return v;}
function head(v){if(!v||!Number.isInteger(v.seq)||v.seq<0||v.seq>16||(!v.seq&&!same(v,genesis())))throw Error('trusted head');return {seq:v.seq,tag:pin(v.tag)};}
async function identity(path){const s=await lstat(path);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');return await realpath(path);}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('evidence size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('evidence size');return b.subarray(0,n);}finally{await f.close();}}
const intentName=h=>'intent-'+h.seq+'-'+h.tag+'.json',receiptName=h=>'receipt-'+h.seq+'-'+h.tag+'.json';
function copyInput(i){const out={manifestDigest:pin(i?.manifestDigest)};for(const [k,min,max] of [['left',4096,4096],['right',4096,4096],['manifest',1,32768]]){const v=i[k];if(!(v instanceof Uint8Array)||!(v.buffer instanceof ArrayBuffer)||v.length<min||v.length>max)throw Error('input bytes');out[k]=new Uint8Array(v);}
 // Strict subset of JSON: exact JSON.stringify spelling, including key order and no
 // whitespace/duplicate members. Existing R55D.1 format remains unchanged.
 const text=dec.decode(out.manifest);if(JSON.stringify(JSON.parse(text))!==text)throw Error('canonical manifest required');return out;}
export async function openDurableEvidence({journal,dir,evidenceDir,phase=async()=>{}}){
 if(!(journal?.moduleBytes instanceof Uint8Array)||!(journal.moduleBytes.buffer instanceof ArrayBuffer)||journal.moduleBytes.length<8||journal.moduleBytes.length>65536)throw Error('module bytes');
 journal={...journal,moduleBytes:new Uint8Array(journal.moduleBytes)};
 const [j,c,e]=await Promise.all([identity(journal.dir),identity(dir),identity(evidenceDir)]),paths=[j,c,e];for(let i=0;i<3;i++)for(let k=i+1;k<3;k++)if(inside(paths[i],paths[k])||inside(paths[k],paths[i]))throw Error('distinct directories');
 journal.dir=j;const store=await createStore({journal,dir:c}),audit=await createJournal(journal);let busy=false;
 async function run(fn){if(busy)throw Error('evidence busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function assertBytes(name,value){const b=await read(join(e,name));if(!b.equals(Buffer.from(raw(value))))throw Error('evidence conflict');}
 async function publish(name,value){
  const b=raw(value);if(b.length>MAX)throw Error('evidence size');
  try{await assertBytes(name,value);await sync(e);return;}catch(err){if(err.code!=='ENOENT')throw err;}
  let count=0;for await(const _ of await opendir(e)){if(++count>=128)throw Error('evidence inventory');}
  const tmp=join(e,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(b);await f.sync();}finally{await f.close();}
   try{await link(tmp,join(e,name));}catch(err){if(err.code!=='EEXIST')throw err;await assertBytes(name,value);}await sync(e);
  }finally{if(made)await unlink(tmp);}
 }
 async function prepared(input,parent,expectedEvidence){const p=await prepareFrame(input,parent);if(p.evidenceDigest!==expectedEvidence)throw Error('estimate pin mismatch');return p;}
 function intent(p,parent){return {domain:'turing/temporal-intent/v1',stream:journal.stream,moduleHash:journal.moduleHash,maxChunks:journal.maxChunks??128,parent,estimateDigest:p.evidenceDigest,frameDigest:p.frameDigest};}
 const objectName=p=>'estimate-'+p.evidenceDigest+'.json';
 async function requireIntent(p,parent){await assertBytes(intentName(parent),intent(p,parent));await assertBytes(objectName(p),p.evidence);}
 async function finish(p,parent,result){
  const h=head(result.head),stateHash=pin(result.state.stateHash);
  const record=await seal(journal.key,journal.stream,parent,raw(['turing/large-chunk-journal/v1',journal.moduleHash,journal.maxChunks??128,p.frameDigest,h.seq,stateHash]));
  if(!same(record,h)||h.seq!==parent.seq+1)throw Error('journal frame reconciliation');
  const receipt={domain:'turing/temporal-durable-receipt/v1',stream:journal.stream,parent,head:h,frameDigest:p.frameDigest,estimateDigest:p.evidenceDigest,stateHash};
  await publish(receiptName(h),receipt);await phase('receipt-durable');return {receipt,receiptDigest:await digest(raw(receipt)),state:result.state,head:h};
 }
 async function append(input,expectedHead,expectedEvidence){const parent=head(expectedHead),i=copyInput(input),pinE=pin(expectedEvidence);return run(async()=>{
  const p=await prepared(i,parent,pinE);await store.recover(parent);
  // Publish one immutable intent per parent. Conflicting abandoned intents
  // deliberately block a different input; no silent replacement or deletion.
  await publish(intentName(parent),intent(p,parent));await publish(objectName(p),p.evidence);await phase('intent-durable');
  const result=await store.append(p.frame,p.frameDigest,parent);await phase('journal-acknowledged');
  return {...await finish(p,parent,result),projectedSamples:result.projectedSamples};
 });}
 async function reconcile(input,expectedParent,expectedSuccessor,expectedEvidence){const parent=head(expectedParent),successor=head(expectedSuccessor),i=copyInput(input),pinE=pin(expectedEvidence);return run(async()=>{
  const p=await prepared(i,parent,pinE);await requireIntent(p,parent);
  const result=await audit.recover(parent,{allowPending:true});if(!result.pending||!same(result.head,successor))throw Error('explicit successor mismatch');
  // Check exact frame commitment before materializing any derived checkpoint.
  const r=await seal(journal.key,journal.stream,parent,raw(['turing/large-chunk-journal/v1',journal.moduleHash,journal.maxChunks??128,p.frameDigest,successor.seq,result.state.stateHash]));
  if(!same(r,successor))throw Error('journal frame reconciliation');
  await store.materialize(successor);return finish(p,parent,result);
 });}
 return Object.freeze({append,reconcile,materialize:h=>run(()=>store.materialize(head(h)))});
}
