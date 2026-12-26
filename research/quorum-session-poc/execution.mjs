// Bounded deterministic graph computation and independently checkable quorum evidence.
// This is a synthetic graph operation, not verification of the signed graph journal.
import {createHash} from 'node:crypto';
import {validatePolicy,canonicalFloor,verifyQuorum} from './quorum.mjs';
const fail=m=>{throw Error(m);};
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const uint=v=>Number.isSafeInteger(v)&&v>=0;
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('invalid execution fields');};
const hash=(domain,v)=>createHash('sha256').update(domain+'\0').update(JSON.stringify(v)).digest('hex');
export const EXECUTION_LIMITS=Object.freeze({nodes:128,edges:256,roots:16,hops:8,receipts:128});
export function canonicalRequest(r){
  const authenticated=r?.schema==='turing.journal-reachability.v1';
  exact(r,['schema','job_id','nodes','edges','roots','max_hops',...(authenticated?['journal_sha256']:[])]);
  if((!authenticated&&r.schema!=='turing.reachability.v1')||(authenticated&&!hex(r.journal_sha256,64))||!hex(r.job_id,32)||!uint(r.max_hops)||r.max_hops>EXECUTION_LIMITS.hops)fail('invalid execution request');
  if(!Array.isArray(r.nodes)||!r.nodes.length||r.nodes.length>EXECUTION_LIMITS.nodes||[...r.nodes].some(n=>!hex(n,32))||new Set(r.nodes).size!==r.nodes.length)fail('invalid nodes');
  const nodes=[...r.nodes].sort(),set=new Set(nodes);
  if(!Array.isArray(r.roots)||!r.roots.length||r.roots.length>EXECUTION_LIMITS.roots||[...r.roots].some(n=>!set.has(n))||new Set(r.roots).size!==r.roots.length)fail('invalid roots');
  if(!Array.isArray(r.edges)||r.edges.length>EXECUTION_LIMITS.edges||[...r.edges].some(e=>!Array.isArray(e)||e.length!==2||!set.has(e[0])||!set.has(e[1])))fail('invalid edges');
  const edges=r.edges.map(e=>[...e]).sort((a,b)=>a[0]===b[0]?cmp(a[1],b[1]):cmp(a[0],b[0]));
  if(edges.some((e,i)=>i&&e[0]===edges[i-1][0]&&e[1]===edges[i-1][1]))fail('duplicate edge');
  return {schema:r.schema,job_id:r.job_id,nodes,edges,roots:[...r.roots].sort(),max_hops:r.max_hops,...(authenticated?{journal_sha256:r.journal_sha256}:{})};
}
export function requestDigest(r){return hash('turing.execution-request.v1',canonicalRequest(r));}
export function membershipDigest(p){const {root,pins,threshold}=validatePolicy(p);return hash('turing.quorum-membership.v1',{root,pins,threshold});}
export function challengeFor(s){
  if(!hex(s.salt,64)||!hex(s.request_sha256,64)||!hex(s.policy_sha256,64)||!uint(s.issued_at_ms)||!uint(s.expires_at_ms)||s.expires_at_ms-s.issued_at_ms!==30000)fail('invalid execution session');
  return hash('turing.execution-challenge.v1',{salt:s.salt,request_sha256:s.request_sha256,policy_sha256:s.policy_sha256,floor:canonicalFloor(s.floor),issued_at_ms:s.issued_at_ms,expires_at_ms:s.expires_at_ms});
}
export function compute(r){
  const q=canonicalRequest(r),adj=new Map(q.nodes.map(n=>[n,[]])),distance=new Map(q.roots.map(n=>[n,0])),queue=[...q.roots];
  for(const [a,b] of q.edges)adj.get(a).push(b);
  for(let i=0;i<queue.length;i++){const a=queue[i],d=distance.get(a);if(d===q.max_hops)continue;for(const b of adj.get(a))if(!distance.has(b)){distance.set(b,d+1);queue.push(b);}}
  return {schema:'turing.reachability-result.v1',max_hops:q.max_hops,reachable:[...distance].sort(([a],[b])=>cmp(a,b)).map(([node_id,hops])=>({node_id,hops}))};
}
// Q22: exact shortest-hop certificate, using labels, closure and predecessor witnesses.
// No traversal, no backend trust: every finite label has a descending path to a root.
export function verifyReachabilityResult(request,candidate){
  const q=canonicalRequest(request),idx=new Map(q.nodes.map((n,i)=>[n,i])),roots=new Set(q.roots);
  const bad=()=>fail('execution backend parity mismatch');
  if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)||Object.keys(candidate).join(',')!=='schema,max_hops,reachable'||candidate.schema!=='turing.reachability-result.v1'||candidate.max_hops!==q.max_hops||!Array.isArray(candidate.reachable)||candidate.reachable.length>q.nodes.length)bad();
  const d=new Uint8Array(q.nodes.length).fill(255),parent=new Uint8Array(q.nodes.length),reachable=[];
  let prev=-1;
  for(const row of candidate.reachable){
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).join(',')!=='node_id,hops')bad();
    const i=idx.get(row.node_id),h=row.hops;
    if(i===undefined||i<=prev||!uint(h)||h>q.max_hops||(h===0)!==roots.has(row.node_id))bad();
    d[i]=h;prev=i;reachable.push({node_id:row.node_id,hops:h});
  }
  for(const r of q.roots)if(d[idx.get(r)]!==0)bad();
  for(const [a,b] of q.edges){
    const i=idx.get(a),j=idx.get(b);
    if(d[i]<q.max_hops&&d[j]>d[i]+1)bad();
    if(d[i]<q.max_hops&&d[j]===d[i]+1)parent[j]=1;
  }
  for(let i=0;i<d.length;i++)if(d[i]!==255&&d[i]!==0&&!parent[i])bad();
  return {schema:'turing.reachability-result.v1',max_hops:q.max_hops,reachable};
}
const canonicalAnchor=a=>({schema:a.schema,witness_id:a.witness_id,root_sha256:a.root_sha256,floor:canonicalFloor(a.floor),challenge:a.challenge,issued_at_ms:a.issued_at_ms,expires_at_ms:a.expires_at_ms,signature_base64url:a.signature_base64url});
export function makeReceipt(policy,request,session,anchors,now,evaluate){
  const p=validatePolicy(policy),q=canonicalRequest(request),request_sha256=requestDigest(q),policy_sha256=membershipDigest(p);
  if(session.request_sha256!==request_sha256||session.policy_sha256!==policy_sha256||JSON.stringify(canonicalFloor(session.floor))!==JSON.stringify(p.floor)||session.challenge!==challengeFor(session)||!uint(now)||now<session.issued_at_ms||now>=session.expires_at_ms||!Array.isArray(anchors)||anchors.length>p.pins.length||anchors.some(a=>!a||a.issued_at_ms<session.issued_at_ms))fail('execution session mismatch or expired');
  const proof=verifyQuorum({...p,anchors,challenge:session.challenge,now});
  let result;
  if(evaluate===undefined)result=compute(q);
  else{
    if(typeof evaluate!=='function')fail('execution backend parity mismatch');
    result=verifyReachabilityResult(q,evaluate(structuredClone(q),structuredClone(p)));
  }
  const body={schema:'turing.execution-receipt.v1',job_id:q.job_id,request_sha256,policy_sha256,floor:p.floor,salt:session.salt,challenge:session.challenge,issued_at_ms:session.issued_at_ms,expires_at_ms:session.expires_at_ms,verified_at_ms:now,accepted:proof.accepted,anchors:anchors.map(canonicalAnchor).sort((a,b)=>cmp(a.witness_id,b.witness_id)),result,result_sha256:hash('turing.execution-result.v1',result)};
  return {...body,receipt_sha256:hash('turing.execution-receipt.v1',body)};
}
// Historical verification under an independently pinned policy/floor. This does
// not prove the host actually executed at the claimed time or consumed a nonce.
export function verifyReceipt(policy,request,receipt){
  const expected=makeReceipt(policy,request,receipt,receipt.anchors,receipt.verified_at_ms);
  if(JSON.stringify(receipt)!==JSON.stringify(expected))fail('execution receipt mismatch');
  return expected;
}
