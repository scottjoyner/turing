// Q16 reference reuse contract, not a live SensorGraph/Magnitude adapter.
import {createHash} from 'node:crypto';
import {canonicalRequest,compute,membershipDigest,requestDigest,verifyReceipt} from './execution.mjs';
import {validatePolicy} from './quorum.mjs';
import {portableKernel,computePortable} from './portable.mjs';
import {journalRequest} from './journal.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=(domain,x)=>createHash('sha256').update(domain+'\0').update(JSON.stringify(x)).digest('hex');
export const REUSE_CAP=32;
// Job identity is intentionally excluded from result reuse, never from receipts.
export function reuseIdentity(request,policy,kernelSha){
  const q=canonicalRequest(request),p=validatePolicy(policy);
  if(q.schema!=='turing.journal-reachability.v1'||!hex(kernelSha))throw Error('authenticated journal and kernel pin required');
  const source={schema:'turing.reuse-source.v1',policy_sha256:membershipDigest(p),floor:p.floor,journal_sha256:q.journal_sha256,kernel_sha256:kernelSha,operation:'turing.reachability-result.v1',input_sha256:requestDigest({...q,job_id:'0'.repeat(32)})};
  return {...source,reuse_sha256:digest('turing.reuse-identity.v1',source)};
}
// Trusted host supplies an independently pinned module. The store is ephemeral.
export async function createReuseBackend(bytes,expectedSha,{capacity=REUSE_CAP}={}){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>65536||!hex(expectedSha)||!Number.isInteger(capacity)||capacity<0||capacity>REUSE_CAP)throw Error('invalid reuse backend configuration');
  const code=Buffer.from(bytes);
  if(createHash('sha256').update(code).digest('hex')!==expectedSha)throw Error('kernel digest mismatch');
  const kernel=await portableKernel(code),cache=new Map();
  let hits=0,misses=0,evictions=0;
  const evaluate=(request,policy)=>{
    const q=canonicalRequest(request),id=reuseIdentity(q,policy,expectedSha),key=id.reuse_sha256;
    if(cache.has(key)){hits++;return structuredClone(cache.get(key));}
    misses++;const {result}=computePortable(kernel,q);
    // Retain only independently recomputed exact results, not proof or receipt.
    if(JSON.stringify(result)!==JSON.stringify(compute(q)))throw Error('portable result parity mismatch');
    if(capacity){if(cache.size===capacity){cache.delete(cache.keys().next().value);evictions++;}cache.set(key,structuredClone(result));}
    return result;
  };
  return Object.freeze({evaluate,identity:(q,p)=>reuseIdentity(q,p,expectedSha),stats:()=>({hits,misses,evictions,entries:cache.size}),clear:()=>cache.clear()});
}
// Portable handoff: verified historical evidence, never backend attestation or authorization.
export function verifiedReuseLink(journal,query,trust,receipt,candidateKernelSha){
  const q=journalRequest(journal,query,trust),r=verifyReceipt(trust.policy,q,receipt);
  return {schema:'turing.verified-reuse-link.v1',source:reuseIdentity(q,trust.policy,candidateKernelSha),job_id:r.job_id,request_sha256:r.request_sha256,receipt_sha256:r.receipt_sha256,result_sha256:r.result_sha256};
}
