// Q18: local, read-only dependency observation chain. External pins are trusted.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {rootDigest} from './quorum.mjs';
import {journalRequest} from './journal.mjs';
import {reuseIdentity} from './reuse.mjs';
import {verifyEvidence} from './evidence.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const digest=v=>createHash('sha256').update('turing.dependency-observation.v1\0').update(JSON.stringify(v)).digest('hex');
// A host may construct the expected pin separately; this helper is not a signer.
export function dependencyObservation(journal,query,trust,kernelSha,position){
  if(!exact(position,['revision','previous_sha256'])||!Number.isSafeInteger(position.revision)||position.revision<1||!hex(position.previous_sha256)||(position.revision===1)!==(position.previous_sha256==='0'.repeat(64)))throw Error('invalid dependency position');
  const source=reuseIdentity(journalRequest(journal,query,trust),trust.policy,kernelSha);
  const body={schema:'turing.dependency-observation.v1',root_sha256:rootDigest(trust.policy.root),revision:position.revision,previous_sha256:position.previous_sha256,source};
  return {...body,observation_sha256:digest(body)};
}
export class DependencyTracker{
  #root;#current=null;
  constructor(rootSha){if(!hex(rootSha))throw Error('invalid dependency root pin');this.#root=rootSha;}
  // Independently supplied current digest is mandatory on every admission.
  observe(journal,query,trust,kernelSha,position,expectedSha){
    const next=dependencyObservation(journal,query,trust,kernelSha,position);
    if(next.root_sha256!==this.#root||!hex(expectedSha)||next.observation_sha256!==expectedSha)throw Error('dependency observation pin mismatch');
    const old=this.#current;
    if(old){
      if(same(old,next))return structuredClone(old);
      if(next.revision<=old.revision)throw Error('dependency revision rollback or fork');
      if(next.revision!==old.revision+1||next.previous_sha256!==old.observation_sha256)throw Error('dependency predecessor mismatch');
      const a=old.source.floor,b=next.source.floor;
      if(b.generation<a.generation||(b.generation===a.generation&&!same(a,b)))throw Error('dependency authority rollback or fork');
    }
    this.#current=next;return structuredClone(next);
  }
  // Pins must come from an independent trusted current-state source, not evidence.
  compare(bundle,historicalTrust,historicalKernelSha,expectedCurrentSha){
    const c=this.#current;
    if(!c||!hex(expectedCurrentSha)||c.observation_sha256!==expectedCurrentSha)throw Error('current dependency pin mismatch');
    const {link}=verifyEvidence(bundle,historicalTrust,{root_sha256:this.#root,kernel_sha256:historicalKernelSha}),a=link.source,b=c.source;
    if(a.floor.generation>b.floor.generation||(a.floor.generation===b.floor.generation&&!same(a.floor,b.floor)))throw Error('historical authority ahead or forked');
    const changes=['policy_sha256','floor','journal_sha256','kernel_sha256','operation','input_sha256'].filter(k=>!same(a[k],b[k]));
    const matches=a.reuse_sha256===b.reuse_sha256;
    if(matches!==(!changes.length))throw Error('dependency identity inconsistency');
    return {status:matches?'MATCHES_PINNED_OBSERVATION':'CHANGED',changes,observation_sha256:c.observation_sha256,revision:c.revision,historical_reuse_sha256:a.reuse_sha256,current_reuse_sha256:b.reuse_sha256,authorizes_execution:false,economic_decision:'NOT_EVALUATED'};
  }
}
