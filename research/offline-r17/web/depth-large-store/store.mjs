import {lstat,realpath} from 'node:fs/promises';
import {relative,isAbsolute} from 'node:path';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {openCheckpointStore} from '../depth-large-checkpoint-store/store.mjs';
import {genesis} from '../poc009/chain.mjs';
const SHA=/^[a-f0-9]{64}$/;
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>16||typeof h.tag!=='string'||!SHA.test(h.tag)||(!h.seq&&h.tag!==genesis().tag))throw Error('trusted head');return {seq:h.seq,tag:h.tag};}
async function privateDir(p){const s=await lstat(p);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private directory');return realpath(p);}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
// The journal remains the sole commit authority; checkpoints are derived files.
export async function createStore({journal,dir,phase=async()=>{}}){
 if(!(journal.moduleBytes instanceof Uint8Array)||!(journal.moduleBytes.buffer instanceof ArrayBuffer)||journal.moduleBytes.length<8||journal.moduleBytes.length>65536)throw Error('module bytes');
 journal={...journal,moduleBytes:new Uint8Array(journal.moduleBytes)};
 const dst=await privateDir(dir),src=await privateDir(journal.dir);if(inside(dst,src)||inside(src,dst))throw Error('distinct directories');
 const j=await createJournal({...journal,dir:src}),store=await openCheckpointStore({dir:dst,journal:j,phase});let busy=false;
 async function exclusive(fn){if(busy)throw Error('store busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function materialize(expected){const h=head(expected);return exclusive(async()=>{const c=await j.exportCheckpoint(h),r=await store.publish(c.bytes,h);return {head:r.head,state:r.state,pending:false};});}
 async function recover(expected){const h=head(expected);return exclusive(async()=>{const c=await store.load(h),r=await store.publish(c.bytes,h);return {head:r.head,state:r.state,pending:false};});}
 async function checkpoint(expected){const h=head(expected);return exclusive(()=>store.load(h));}
 async function view(expected){const h=head(expected);return exclusive(async()=>j.openCheckpointView((await store.load(h)).bytes,h));}
 async function append(input,digest,expected){const h=head(expected);if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<100||input.length>16480)throw Error('frame bytes');const b=new Uint8Array(input);return exclusive(async()=>{const cp=await store.load(h),r=await j.appendCheckpoint(b,digest,h,cp.bytes);
  // Journal may be committed even if the derived checkpoint cannot be published.
  // No implicit adoption or fallback; caller must recover using original replay.
  await store.publish(r.bytes,r.head);return {head:r.head,state:r.state,pending:false,projectedSamples:r.projectedSamples};});}
 return Object.freeze({materialize,recover,checkpoint,view,append});
}
