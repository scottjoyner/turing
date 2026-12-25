// Local SQLite host adapter; trusted private directory and trusted callers only.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {canonicalFloor,validatePolicy,verifyQuorum} from './quorum.mjs';
export const DURABLE_LIMITS=Object.freeze({pending:128,ttl_ms:30000,busy_ms:5000});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const digest=p=>createHash('sha256').update('turing.quorum-membership.v1\0').update(JSON.stringify({root:p.root,pins:p.pins,threshold:p.threshold})).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const deny=error=>({error});
const good=value=>({value});
export class DurableQuorumGate {
  #db; #policy; #pin; #clock;
  static create(path,policy,opts={}) {return new DurableQuorumGate(path,policy,opts,true);}
  static open(path,policy,opts={}) {return new DurableQuorumGate(path,policy,opts,false);}
  constructor(path,policy,{clock=Date.now}={},create=false){
    if(typeof clock!=='function')throw Error('invalid trusted clock');
    this.#policy=validatePolicy(policy);this.#pin=digest(this.#policy);this.#clock=clock;
    if(create)closeSync(openSync(path,'wx',0o600));
    else if(!statSync(path).isFile())throw Error('not a local state file');
    this.#db=new DatabaseSync(path);
    try{
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      if(create){
        this.#db.exec('PRAGMA journal_mode=DELETE;');
        this.#tx(()=>{
          this.#db.exec(`CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1), policy TEXT NOT NULL, floor TEXT NOT NULL, last_ms INTEGER NOT NULL) STRICT;
            CREATE TABLE pending(challenge TEXT PRIMARY KEY, issued INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;`);
          this.#db.prepare('INSERT INTO state VALUES(1,?,?,?)').run(this.#pin,JSON.stringify(this.#policy.floor),this.#time());return good(null);
        });
      }else{
        this.#tx(()=>{const s=this.#read();if(!same(s.floor,this.#policy.floor))throw Error('external floor pin mismatch');return good(null);});
      }
    }catch(e){this.#db.close();throw e;}
  }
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
  #tx(fn){
    this.#db.exec('BEGIN IMMEDIATE');let r;
    try{r=fn();this.#db.exec('COMMIT');}catch(e){try{this.#db.exec('ROLLBACK');}catch{}throw e;}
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
    this.#db.prepare('DELETE FROM pending WHERE challenge=?').run(challenge);
    try{
      if(!Array.isArray(anchors)||anchors.length>this.#policy.pins.length||anchors.some(a=>!a||a.issued_at_ms<s.issued))throw Error('invalid session anchors');
      const r=verifyQuorum({...this.#policy,floor,anchors,challenge,now});
      return good({...r,challenge,policy_sha256:this.#pin});
    }catch(e){return deny(e.message||'invalid proof');}
  });}
  // Trusted host must verify receipt signature and predecessor linkage first.
  installVerifiedFloor(expected,next){return this.#operate((old)=>{
    let e,n;try{e=canonicalFloor(expected);n=canonicalFloor(next);}catch(err){return deny(err.message);}
    if(!same(e,old))return deny('floor compare-and-swap conflict');
    if(n.generation!==old.generation+1||n.contract_ref.registry_id!==old.contract_ref.registry_id||n.contract_ref.contract_id!==old.contract_ref.contract_id||n.contract_ref.version<old.contract_ref.version||(n.contract_ref.version===old.contract_ref.version&&!same(n.contract_ref,old.contract_ref))||n.receipt_sha256===old.receipt_sha256)return deny('invalid verified floor successor');
    this.#db.prepare('UPDATE state SET floor=? WHERE id=1').run(JSON.stringify(n));this.#db.exec('DELETE FROM pending');return good(n);
  });}
}
