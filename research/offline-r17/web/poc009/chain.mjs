// Host-side authenticated journal; keys and trusted heads are external trust anchors.
const enc = new TextEncoder();
export const MAX_RECORD = 1024;
const hex = b => Array.from(new Uint8Array(b), x=>x.toString(16).padStart(2,'0')).join('');
export const genesis = () => ({seq:0, tag:'0'.repeat(64)});
function message(stream, head, payload) {
  if(typeof stream !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(stream) || !Number.isSafeInteger(head.seq) || head.seq<0 || head.seq>=Number.MAX_SAFE_INTEGER || !/^[0-9a-f]{64}$/.test(head.tag) || !(payload instanceof Uint8Array) || !payload.length || payload.length>MAX_RECORD) throw Error('invalid record');
  return enc.encode(JSON.stringify(['turing/journal/v1',stream,head.seq+1,head.tag,hex(payload)]));
}
export async function seal(key, stream, head, payload) {
  const bytes=message(stream,head,payload);
  return {seq:head.seq+1,prev:head.tag,payload:JSON.parse(new TextDecoder().decode(bytes))[4],tag:hex(await crypto.subtle.sign('HMAC',key,bytes))};
}
export async function verifyChain(key,stream,records,trusted,max=10000) {
  if(!Array.isArray(records)||records.length>max||!trusted||trusted.seq!==records.length) throw Error('length mismatch');
  let head=genesis();
  for(const r of records){
    if(!r||r.seq!==head.seq+1||r.prev!==head.tag||typeof r.payload!=='string'||r.payload.length>MAX_RECORD*2||! /^(?:[0-9a-f]{2})+$/.test(r.payload)||! /^[0-9a-f]{64}$/.test(r.tag)) throw Error('invalid frame');
    const decode=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
    if(!await crypto.subtle.verify('HMAC',key,decode(r.tag),message(stream,head,decode(r.payload)))) throw Error('authentication failed');
    head={seq:r.seq,tag:r.tag};
  }
  if(head.tag!==trusted.tag) throw Error('head mismatch');
  return head;
}
