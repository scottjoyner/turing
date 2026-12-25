import {openAnchoredJournal} from './anchor.mjs';
import {genesis} from '../poc009/chain.mjs';
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
function head(h){if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>16||typeof h.tag!=='string'||!/^[a-f0-9]{64}$/.test(h.tag)||(h.seq===0&&!same(h,genesis())))throw Error('trusted minimum head');return {seq:h.seq,tag:h.tag};}
// Uses the existing R37 on-disk ABI. The externally retained minimum must be
// supplied on every open. A live session also remembers its highest verified head.
export async function openMonotonicJournal({minimumHead,...config}){
 let floor=head(minimumHead),busy=false;
 if(config.initialize===true&&floor.seq!==0)throw Error('initialization requires genesis minimum');
 const journal=await openAnchoredJournal(config);
 async function refresh(allowPending){const r=await journal.recover({minimumHead:floor,allowPending});floor=head(r.anchoredHead);return r;}
 await refresh(true);
 async function exclusive(fn){if(busy)throw Error('monotonic busy');busy=true;try{return await fn();}finally{busy=false;}}
 function recover({allowPending=false}={}){return exclusive(()=>refresh(allowPending===true));}
 async function append(bytes,hash,expected){
  const e=head(expected);if(!(bytes instanceof Uint8Array)||!(bytes.buffer instanceof ArrayBuffer)||bytes.length<100||bytes.length>16480)throw Error('frame bytes');const copy=new Uint8Array(bytes);
  return exclusive(async()=>{const current=await refresh(false);if(!same(e,current.anchoredHead))throw Error('stale monotonic head');const out=await journal.append(copy,hash,e);floor=head(out.anchoredHead);return out;});
 }
 async function adopt(expected,successor){const e=head(expected),next=head(successor);return exclusive(async()=>{const current=await refresh(true);if(!same(e,current.anchoredHead))throw Error('stale monotonic head');if(!current.pending||!same(next,current.head))throw Error('pending successor mismatch');const out=await journal.adopt(e,next);floor=head(out.anchoredHead);return out;});}
 return Object.freeze({recover,append,adopt,minimumHead:()=>({...floor})});
}
