// Trusted host session gate around the standalone quorum reference.
import {createHash,randomBytes} from 'node:crypto';
import {canonicalFloor,validatePolicy,verifyQuorum} from './quorum.mjs';
const MAX_PENDING=128, TTL_MS=30000;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export class QuorumSessionGate {
  #policy; #clock; #last=-1; #pending=new Map(); #policyDigest;
  constructor(policy,{clock=Date.now}={}) {
    if(typeof clock!=='function')throw Error('invalid trusted clock');
    this.#policy=validatePolicy(policy); this.#clock=clock;
    const {root,pins,threshold}=this.#policy;
    this.#policyDigest=createHash('sha256').update('turing.quorum-membership.v1\0').update(JSON.stringify({root,pins,threshold})).digest('hex');
  }
  #now(){const now=this.#clock();if(!Number.isSafeInteger(now)||now<0||now<this.#last)throw Error('invalid or regressed host clock');this.#last=now;return now;}
  #prune(now){for(const [k,v] of this.#pending)if(now>=v.expires_at_ms)this.#pending.delete(k);}
  issue(){
    const now=this.#now();this.#prune(now);
    if(this.#pending.size>=MAX_PENDING||!Number.isSafeInteger(now+TTL_MS))throw Error('session capacity or clock limit');
    let challenge;do{challenge=randomBytes(32).toString('hex');}while(this.#pending.has(challenge));
    const session={challenge,issued_at_ms:now,expires_at_ms:now+TTL_MS,policy_sha256:this.#policyDigest,floor:structuredClone(this.#policy.floor)};
    this.#pending.set(challenge,session);return structuredClone(session);
  }
  finish(challenge,anchors){
    const now=this.#now();this.#prune(now);
    const session=this.#pending.get(challenge);if(!session)throw Error('unknown, expired or consumed challenge');
    // One attempt only, even if the submitted proof is invalid. Retry requires a new challenge.
    this.#pending.delete(challenge);
    if(!Array.isArray(anchors)||anchors.length>this.#policy.pins.length||anchors.some(a=>!a||a.issued_at_ms<session.issued_at_ms))throw Error('invalid session anchors');
    const result=verifyQuorum({...this.#policy,anchors,challenge,now});
    return {...result,challenge,policy_sha256:this.#policyDigest};
  }
  current(){return structuredClone(this.#policy.floor);}
  // TRUSTED HOST ONLY: receipt signature and successor linkage must already be verified.
  // This is in-memory arbitration, not a receipt verifier or a durable CAS.
  installVerifiedFloor(expected,next){
    this.#now();const old=this.#policy.floor,e=canonicalFloor(expected),n=canonicalFloor(next);
    if(!same(e,old))throw Error('floor compare-and-swap conflict');
    if(n.generation!==old.generation+1||n.contract_ref.registry_id!==old.contract_ref.registry_id||n.contract_ref.contract_id!==old.contract_ref.contract_id||n.contract_ref.version<old.contract_ref.version||(n.contract_ref.version===old.contract_ref.version&&!same(n.contract_ref,old.contract_ref))||n.receipt_sha256===old.receipt_sha256)throw Error('invalid verified floor successor');
    this.#policy.floor=n;this.#pending.clear();return this.current();
  }
}
