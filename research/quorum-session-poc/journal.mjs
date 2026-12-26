// Q14 reference format: signed complete mutation journal, not the fleet Rust wire format.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {canonicalFloor,rootDigest,validatePolicy} from './quorum.mjs';
import {canonicalRequest,requestDigest,membershipDigest,verifyReceipt} from './execution.mjs';
const fail=m=>{throw Error(m);};
const exact=(v,k)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==k.length||k.some(x=>!Object.hasOwn(v,x)))fail('invalid journal fields');};
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const id=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9._:-]{0,127}$/.test(v);
function decode(v,n){if(typeof v!=='string'||v.length!==Math.ceil(n*8/6)||!/^[A-Za-z0-9_-]+$/.test(v))fail('invalid journal key or signature');const b=Buffer.from(v,'base64url');if(b.length!==n||b.toString('base64url')!==v)fail('invalid journal key or signature');return b;}
export const JOURNAL_LIMITS=Object.freeze({events:512,nodes:128,edges:256,bytes:131072});
function body(j){
  exact(j,['schema','signer_id','signer_key','root_sha256','floor','events','signature_base64url']);
  if(j.schema!=='turing.signed-journal-reference.v1'||!id(j.signer_id)||!hex(j.root_sha256,64)||!Array.isArray(j.events)||j.events.length>JOURNAL_LIMITS.events)fail('invalid journal envelope');
  decode(j.signer_key,32);const events=[];
  for(let i=0;i<j.events.length;i++){
    const e=j.events[i],node=e?.op==='put_node'||e?.op==='delete_node',edge=e?.op==='put_edge'||e?.op==='delete_edge';
    if(!node&&!edge)fail('invalid journal mutation');
    exact(e,node?['seq','op','node_id']:['seq','op','from','to']);
    if(e.seq!==i+1||(node?!hex(e.node_id,32):!hex(e.from,32)||!hex(e.to,32)))fail('invalid journal sequence or node identity');
    events.push(node?{seq:e.seq,op:e.op,node_id:e.node_id}:{seq:e.seq,op:e.op,from:e.from,to:e.to});
  }
  return {schema:j.schema,signer_id:j.signer_id,signer_key:j.signer_key,root_sha256:j.root_sha256,floor:canonicalFloor(j.floor),events};
}
export function journalSigningBytes(j){const b=Buffer.from('turing.signed-journal-reference.v1\0'+JSON.stringify(body(j)));if(b.length>JOURNAL_LIMITS.bytes)fail('journal byte limit');return b;}
export function journalHead(j){return createHash('sha256').update('turing.journal-head-reference.v1\0').update(journalSigningBytes(j)).digest('hex');}
export function verifyJournal(j,{policy,signer,expectedHead}){
  const p=validatePolicy(policy),b=body(j);exact(signer,['signer_id','public_key_base64url']);
  if(!id(signer.signer_id)||signer.signer_id!==b.signer_id||signer.public_key_base64url!==b.signer_key||b.root_sha256!==rootDigest(p.root)||JSON.stringify(b.floor)!==JSON.stringify(p.floor))fail('journal authority mismatch');
  const key=decode(signer.public_key_base64url,32);
  if([p.root.public_key_base64url,...p.pins.map(x=>x.public_key_base64url)].includes(signer.public_key_base64url))fail('journal signer must use separate key');
  const head=journalHead(j);if(!hex(expectedHead,64)||head!==expectedHead)fail('journal head mismatch');
  const pk=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),key]),format:'der',type:'spki'});
  if(!verify(null,journalSigningBytes(j),pk,decode(j.signature_base64url,64)))fail('invalid journal signature');
  const nodes=new Set(),edges=new Map();
  for(const e of b.events){
    if(e.op==='put_node'){if(nodes.has(e.node_id)||nodes.size>=JOURNAL_LIMITS.nodes)fail('duplicate node or journal capacity');nodes.add(e.node_id);}
    else if(e.op==='delete_node'){if(!nodes.has(e.node_id)||[...edges.values()].some(([a,b])=>a===e.node_id||b===e.node_id))fail('missing or referenced node');nodes.delete(e.node_id);}
    else{const k=e.from+e.to;if(!nodes.has(e.from)||!nodes.has(e.to))fail('dangling journal edge');if(e.op==='put_edge'){if(edges.has(k)||edges.size>=JOURNAL_LIMITS.edges)fail('duplicate edge or journal capacity');edges.set(k,[e.from,e.to]);}else if(!edges.delete(k))fail('missing journal edge');}
  }
  return {head,nodes:[...nodes].sort(),edges:[...edges.values()].sort((a,b)=>a[0]+a[1]<b[0]+b[1]?-1:a[0]+a[1]>b[0]+b[1]?1:0)};
}
// The host supplies independent current pins; the query cannot supply graph rows.
export function journalRequest(j,query,trust){
  exact(query,['job_id','roots','max_hops']);const g=verifyJournal(j,trust);
  return canonicalRequest({schema:'turing.journal-reachability.v1',job_id:query.job_id,nodes:g.nodes,edges:g.edges,roots:query.roots,max_hops:query.max_hops,journal_sha256:g.head});
}
function guard(request,trust){return {floor:canonicalFloor(trust.policy.floor),policy_sha256:membershipDigest(trust.policy),request_sha256:requestDigest(request)};}
export function issueJournal(gate,j,query,trust){const q=journalRequest(j,query,trust);return gate.issueExecution(q,guard(q,trust));}
export function executeJournal(gate,challenge,anchors,j,query,trust){const q=journalRequest(j,query,trust);return gate.executeBound(challenge,anchors,guard(q,trust));}
export function verifyJournalReceipt(j,query,trust,receipt){return verifyReceipt(trust.policy,journalRequest(j,query,trust),receipt);}
