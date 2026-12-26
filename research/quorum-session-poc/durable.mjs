// Local SQLite host adapter; trusted private directory and trusted callers only.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {canonicalFloor,validatePolicy,verifyQuorum} from './quorum.mjs';
import {canonicalRequest,requestDigest,challengeFor,makeReceipt,verifyReceipt,EXECUTION_LIMITS} from './execution.mjs';
import {stateCheckpoint,captureCheckpoint,checkpointFromSnapshot} from './checkpoint.mjs';
export const DURABLE_LIMITS=Object.freeze({pending:128,ttl_ms:30000,busy_ms:5000});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const digest=p=>createHash('sha256').update('turing.quorum-membership.v1\0').update(JSON.stringify({root:p.root,pins:p.pins,threshold:p.threshold})).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const deny=error=>({error});
const good=value=>({value});
export class DurableQuorumGate {
  #db; #policy; #pin; #clock; #witness; #evaluate;
  static create(path,policy,opts={}) {return new DurableQuorumGate(path,policy,opts,true);}
  static open(path,policy,opts={}) {return new DurableQuorumGate(path,policy,opts,false);}
  constructor(path,policy,{clock=Date.now,witness=null,evaluate}={},create=false){
    if(typeof clock!=='function')throw Error('invalid trusted clock');
    if(evaluate!==undefined&&typeof evaluate!=='function')throw Error('invalid trusted execution backend');this.#evaluate=evaluate;
    this.#policy=validatePolicy(policy);this.#pin=digest(this.#policy);this.#clock=clock;this.#witness=witness;
    if(witness&&(!hex(witness.storeId)||typeof witness.read!=='function'||typeof witness.compareAndSwap!=='function'))throw Error('invalid trusted checkpoint witness');
    if(create)closeSync(openSync(path,'wx',0o600));
    else if(!statSync(path).isFile())throw Error('not a local state file');
    this.#db=new DatabaseSync(path);
    try{
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
      if(create){
        this.#db.exec('PRAGMA journal_mode=DELETE;');
        this.#tx(()=>{
          this.#db.exec(`CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1), policy TEXT NOT NULL, floor TEXT NOT NULL, last_ms INTEGER NOT NULL) STRICT;
            CREATE TABLE pending(challenge TEXT PRIMARY KEY, issued INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;`);
          this.#executionSchema();
          if(this.#witness){this.#db.exec('CREATE TABLE checkpoint_meta(id INTEGER PRIMARY KEY CHECK(id=1),store_id TEXT NOT NULL,sequence INTEGER NOT NULL) STRICT;');this.#db.prepare('INSERT INTO checkpoint_meta VALUES(1,?,1)').run(this.#witness.storeId);}
          this.#db.prepare('INSERT INTO state VALUES(1,?,?,?)').run(this.#pin,JSON.stringify(this.#policy.floor),this.#time());return good(null);
        },true);
      }else{
        this.#tx(()=>{const s=this.#read();if(!same(s.floor,this.#policy.floor))throw Error('external floor pin mismatch');this.#executionSchema();return good(null);});
      }
    }catch(e){this.#db.close();throw e;}
  }
  #executionSchema(){this.#db.exec(`CREATE TABLE IF NOT EXISTS bound(challenge TEXT PRIMARY KEY REFERENCES pending(challenge) ON DELETE CASCADE, job_id TEXT NOT NULL UNIQUE, request TEXT NOT NULL, salt TEXT NOT NULL, request_sha256 TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS completed(job_id TEXT PRIMARY KEY, receipt TEXT NOT NULL) STRICT;`);}
  close(){this.#db.close();}
  #time(){const n=this.#clock();if(!Number.isSafeInteger(n)||n<0)throw Error('invalid trusted clock');return n;}
  #read(){
    const s=this.#db.prepare('SELECT policy,floor,last_ms FROM state WHERE id=1').get();
    if(!s||s.policy!==this.#pin||typeof s.floor!=='string'||s.floor.length>4096||!Number.isSafeInteger(s.last_ms)||s.last_ms<0)throw Error('invalid persisted authority state');
    const floor=validatePolicy({...this.#policy,floor:JSON.parse(s.floor)}).floor;
    return {...s,floor};
  }
  // Only return successful proof after commit. Semantic refusals commit any
  // consumption/clock changes; unexpected storage failures roll back and throw.
  #tx(fn,initial=false){
    this.#db.exec('BEGIN IMMEDIATE');let r,advanced=false;
    try{
      const marked=!!this.#db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='checkpoint_meta'").get();
      if(!initial&&marked!==!!this.#witness)throw Error('checkpoint mode mismatch');
      let prior=null;
      if(this.#witness){
        if(!initial){prior=stateCheckpoint(this.#db);if(prior.store_id!==this.#witness.storeId)throw Error('checkpoint store identity mismatch');}
        if(!same(this.#witness.read(),prior))throw Error('external execution checkpoint mismatch');
      }
      r=fn();
      if(this.#witness){
        let snapshot=captureCheckpoint(this.#db),next=checkpointFromSnapshot(snapshot);
        if(!same(prior,next)){
          if(prior){if(!Number.isSafeInteger(prior.sequence+1))throw Error('checkpoint sequence exhausted');this.#db.prepare('UPDATE checkpoint_meta SET sequence=? WHERE id=1').run(prior.sequence+1);snapshot=captureCheckpoint(this.#db);next=checkpointFromSnapshot(snapshot);}
          // Advance independently retained state BEFORE local commit. Any crash
          // between these commits must fail closed; never auto-adopt local state.
          this.#witness.compareAndSwap(prior,next,snapshot);advanced=true;
        }
      }
      this.#db.exec('COMMIT');
    }catch(e){try{this.#db.exec('ROLLBACK');}catch{}if(advanced)throw Error('checkpoint advanced; local commit uncertain: '+e.message);throw e;}
    if(r.error)throw Error(r.error);return r.value;
  }
  #operate(fn){return this.#tx(()=>{
    const s=this.#read(),now=this.#time();if(now<s.last_ms)return deny('regressed host clock');
    this.#db.prepare('UPDATE state SET last_ms=? WHERE id=1').run(now);
    this.#db.prepare('DELETE FROM pending WHERE expires<=?').run(now);
    return fn(s.floor,now);
  });}
  current(){return this.#operate(f=>good(f));}
  issue(){return this.#operate((floor,now)=>{
    if(this.#db.prepare('SELECT count(*) AS n FROM pending').get().n>=DURABLE_LIMITS.pending||!Number.isSafeInteger(now+DURABLE_LIMITS.ttl_ms))return deny('session capacity or clock limit');
    const challenge=randomBytes(32).toString('hex'),expires=now+DURABLE_LIMITS.ttl_ms;
    this.#db.prepare('INSERT INTO pending VALUES(?,?,?)').run(challenge,now,expires);
    return good({challenge,issued_at_ms:now,expires_at_ms:expires,policy_sha256:this.#pin,floor});
  });}
  finish(challenge,anchors){return this.#operate((floor,now)=>{
    if(!hex(challenge))return deny('unknown, expired or consumed challenge');
    const s=this.#db.prepare('SELECT issued,expires FROM pending WHERE challenge=?').get(challenge);
    if(!s)return deny('unknown, expired or consumed challenge');
    if(this.#db.prepare('SELECT 1 FROM bound WHERE challenge=?').get(challenge))return deny('bound execution challenge requires execution endpoint');
    this.#db.prepare('DELETE FROM pending WHERE challenge=?').run(challenge);
    try{
      if(!Array.isArray(anchors)||anchors.length>this.#policy.pins.length||anchors.some(a=>!a||a.issued_at_ms<s.issued))throw Error('invalid session anchors');
      const r=verifyQuorum({...this.#policy,floor,anchors,challenge,now});
      return good({...r,challenge,policy_sha256:this.#pin});
    }catch(e){return deny(e.message||'invalid proof');}
  });}
  // Trusted host admits the bounded request before issuing the challenge.
  issueExecution(request,guard){return this.#operate((floor,now)=>{
    let q;try{q=canonicalRequest(request);}catch(e){return deny(e.message);}
    if((q.schema==='turing.journal-reachability.v1'&&!guard)||(guard&&(!same(guard.floor,floor)||guard.policy_sha256!==this.#pin||guard.request_sha256!==requestDigest(q))))return deny('journal execution guard mismatch');
    if(this.#db.prepare('SELECT 1 FROM completed WHERE job_id=?').get(q.job_id)||this.#db.prepare('SELECT 1 FROM bound WHERE job_id=?').get(q.job_id))return deny('execution job already exists');
    if(this.#db.prepare('SELECT count(*) AS n FROM completed').get().n>=EXECUTION_LIMITS.receipts||this.#db.prepare('SELECT count(*) AS n FROM pending').get().n>=DURABLE_LIMITS.pending||!Number.isSafeInteger(now+DURABLE_LIMITS.ttl_ms))return deny('execution capacity or clock limit');
    const session={salt:randomBytes(32).toString('hex'),request_sha256:requestDigest(q),policy_sha256:this.#pin,floor,issued_at_ms:now,expires_at_ms:now+DURABLE_LIMITS.ttl_ms};
    session.challenge=challengeFor(session);
    this.#db.prepare('INSERT INTO pending VALUES(?,?,?)').run(session.challenge,now,session.expires_at_ms);
    this.#db.prepare('INSERT INTO bound VALUES(?,?,?,?,?)').run(session.challenge,q.job_id,JSON.stringify(q),session.salt,session.request_sha256);
    return good(session);
  });}
  executeBound(challenge,anchors,guard){return this.#operate((floor,now)=>{
    if(!hex(challenge))return deny('unknown, expired or consumed execution challenge');
    const s=this.#db.prepare('SELECT b.*,p.issued,p.expires FROM bound b JOIN pending p USING(challenge) WHERE challenge=?').get(challenge);
    if(!s)return deny('unknown, expired or consumed execution challenge');
    if((JSON.parse(s.request).schema==='turing.journal-reachability.v1'&&!guard)||(guard&&(!same(guard.floor,floor)||guard.policy_sha256!==this.#pin||guard.request_sha256!==s.request_sha256)))return deny('journal execution guard mismatch');
    this.#db.prepare('DELETE FROM pending WHERE challenge=?').run(challenge);
    if(this.#db.prepare('SELECT count(*) AS n FROM completed').get().n>=EXECUTION_LIMITS.receipts)return deny('execution receipt capacity');
    let receipt;try{receipt=makeReceipt({...this.#policy,floor},JSON.parse(s.request),{salt:s.salt,request_sha256:s.request_sha256,policy_sha256:this.#pin,floor,issued_at_ms:s.issued,expires_at_ms:s.expires,challenge},anchors,now,this.#evaluate);}catch(e){return deny(e.message||'invalid execution proof');}
    // Insert and nonce consumption commit atomically. No external effects here.
    this.#db.prepare('INSERT INTO completed VALUES(?,?)').run(s.job_id,JSON.stringify(receipt));return good(receipt);
  });}
  lookupExecution(request){return this.#operate((floor)=>{
    let q;try{q=canonicalRequest(request);}catch(e){return deny(e.message);}
    const s=this.#db.prepare('SELECT receipt FROM completed WHERE job_id=?').get(q.job_id);
    if(!s)return deny('unknown execution job');
    try{return good(verifyReceipt({...this.#policy,floor},q,JSON.parse(s.receipt)));}catch(e){return deny(e.message||'invalid stored receipt');}
  });}
  // Trusted host must verify receipt signature and predecessor linkage first.
  installVerifiedFloor(expected,next){return this.#operate((old)=>{
    let e,n;try{e=canonicalFloor(expected);n=canonicalFloor(next);}catch(err){return deny(err.message);}
    if(!same(e,old))return deny('floor compare-and-swap conflict');
    if(n.generation!==old.generation+1||n.contract_ref.registry_id!==old.contract_ref.registry_id||n.contract_ref.contract_id!==old.contract_ref.contract_id||n.contract_ref.version<old.contract_ref.version||(n.contract_ref.version===old.contract_ref.version&&!same(n.contract_ref,old.contract_ref))||n.receipt_sha256===old.receipt_sha256)return deny('invalid verified floor successor');
    this.#db.prepare('UPDATE state SET floor=? WHERE id=1').run(JSON.stringify(n));this.#db.exec('DELETE FROM pending');return good(n);
  });}
}
