// Receiver-owned single-use recovery challenges; trusted local SQLite host only.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync} from 'node:fs';
import {createHash,createPublicKey,randomBytes} from 'node:crypto';
import {canonicalCheckpoint} from './checkpoint.mjs';
import {validatePolicy} from './quorum.mjs';
import {decodeRecoveryFrame,FRAME_LIMITS} from './recovery-frame.mjs';
import {verifyEncryptedRecovery} from './encrypted-recovery.mjs';
import {restoreExecutor} from './recovery.mjs';
import {ReceiverAnchor} from './receiver-anchor.mjs';
export const RECEIVER_LIMITS=Object.freeze({pending:128,ttl_ms:30000});
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function pin(p,id){
  if(!p||Object.keys(p).length!==2||typeof p[id]!=='string'||!(/^[a-z0-9][a-z0-9._:-]{0,127}$/).test(p[id])||typeof p.public_key_base64url!=='string'||!(/^[A-Za-z0-9_-]{43}$/).test(p.public_key_base64url)||Buffer.from(p.public_key_base64url,'base64url').toString('base64url')!==p.public_key_base64url)throw Error('invalid receiver pin');
  return {[id]:p[id],public_key_base64url:p.public_key_base64url};
}
// Shared trust normalization for ordinary open and offline recovery.
export function receiverTrust(trust){
    const policy=validatePolicy(trust.policy),expectedCheckpoint=canonicalCheckpoint(trust.expectedCheckpoint),signer=pin(trust.pin,'signer_id'),recipient=pin(trust.recipient,'recipient_id'),key=trust.recipientPrivateKey;
    if([policy.root.public_key_base64url,...policy.pins.map(p=>p.public_key_base64url)].includes(signer.public_key_base64url))throw Error('recovery signer must use separate key');
    if(key?.type!=='private'||key.asymmetricKeyType!=='x25519'||createPublicKey(key).export({format:'jwk'}).x!==recipient.public_key_base64url)throw Error('receiver private key mismatch');
  return {normalized:{policy,expectedCheckpoint,pin:signer,recipient,recipientPrivateKey:key},digest:createHash('sha256').update('turing.recovery-receiver.v1\0').update(JSON.stringify({policy,expectedCheckpoint,signer,recipient})).digest('hex')};
}
export class RecoveryReceiver {
  #db;#trust;#digest;#clock;#readCurrent;#anchor;
  static create(path,trust,opts){return new RecoveryReceiver(path,trust,opts,true);}
  static open(path,trust,opts){return new RecoveryReceiver(path,trust,opts,false);}
  constructor(path,trust,{clock=Date.now,readCurrent,receiverWitness}={},create=false){
    if(typeof clock!=='function'||typeof readCurrent!=='function')throw Error('trusted receiver clock and checkpoint source required');
    const {normalized,digest}=receiverTrust(trust);this.#trust=normalized;this.#digest=digest;this.#clock=clock;this.#readCurrent=readCurrent;
    const {expectedCheckpoint}=normalized;
    this.#current();
    if(create)closeSync(openSync(path,'wx',0o600));else if(!statSync(path).isFile())throw Error('not a receiver state file');
    this.#db=new DatabaseSync(path);
    try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      this.#anchor=new ReceiverAnchor(this.#db,receiverWitness,expectedCheckpoint.store_id);
      if(create){this.#db.exec('PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;');try{this.#db.exec('CREATE TABLE receiver(id INTEGER PRIMARY KEY CHECK(id=1),pin TEXT NOT NULL,last_ms INTEGER NOT NULL) STRICT; CREATE TABLE pending(challenge TEXT PRIMARY KEY,issued INTEGER NOT NULL,expires INTEGER NOT NULL) STRICT;');this.#db.prepare('INSERT INTO receiver VALUES(1,?,?)').run(this.#digest,this.#time());this.#anchor.initialize();this.#db.exec('COMMIT');}catch(e){this.#db.exec('ROLLBACK');throw e;}}
      this.#db.exec('BEGIN IMMEDIATE');try{this.#state();this.#anchor.verify();this.#db.exec('COMMIT');}catch(e){this.#db.exec('ROLLBACK');throw e;}
    }catch(e){this.#db.close();throw e;}
  }
  close(){this.#db.close();}
  #time(){const n=this.#clock();if(!uint(n))throw Error('invalid receiver clock');return n;}
  #current(){const c=canonicalCheckpoint(this.#readCurrent());if(!same(c,this.#trust.expectedCheckpoint))throw Error('receiver current checkpoint mismatch');return c;}
  #state(){const s=this.#db.prepare('SELECT pin,last_ms FROM receiver WHERE id=1').get();if(!s||s.pin!==this.#digest||!uint(s.last_ms))throw Error('receiver persisted trust mismatch');return s;}
  #tx(fn){this.#db.exec('BEGIN IMMEDIATE');let r;try{const s=this.#state(),prior=this.#anchor.verify(),now=this.#time();if(now<s.last_ms)throw Error('regressed receiver clock');this.#db.prepare('UPDATE receiver SET last_ms=? WHERE id=1').run(now);this.#db.prepare('DELETE FROM pending WHERE expires<=?').run(now);r=fn(now);this.#anchor.advance(prior);this.#db.exec('COMMIT');}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e;}if(r.error)throw Error(r.error);return r.value;}
  issue(){this.#current();return this.#tx(now=>{
    const expires=now+RECEIVER_LIMITS.ttl_ms;
    if(!uint(expires)||this.#db.prepare('SELECT count(*) AS n FROM pending').get().n>=RECEIVER_LIMITS.pending)return {error:'receiver session capacity or clock limit'};
    const challenge=randomBytes(32).toString('hex');this.#db.prepare('INSERT INTO pending VALUES(?,?,?)').run(challenge,now,expires);
    return {value:{challenge,issued_at_ms:now,expires_at_ms:expires,checkpoint:structuredClone(this.#trust.expectedCheckpoint)}};
  });}
  #claim(challenge){return this.#tx(now=>{
    const s=this.#db.prepare('SELECT issued,expires FROM pending WHERE challenge=?').get(challenge);
    if(!s)return {error:'unknown, expired or consumed recovery challenge'};
    if(!uint(s.issued)||s.expires!==s.issued+RECEIVER_LIMITS.ttl_ms||s.issued>now||now>=s.expires)throw Error('invalid persisted receiver session');
    this.#db.prepare('DELETE FROM pending WHERE challenge=?').run(challenge);
    return {value:{...s,now}};
  });}
  // Trusted host selects the issued challenge and destination. Malformed wire
  // does not consume it; an admitted frame gets exactly one verification attempt.
  async restore(path,challenge,chunks,{maxCiphertext=FRAME_LIMITS.ciphertext}={}){
    if(!hex(challenge))throw Error('invalid issued recovery challenge');
    const bundle=await decodeRecoveryFrame(chunks,{maxCiphertext});
    const session=this.#claim(challenge); // committed before any verification or restore
    this.#current();
    if(bundle.attestation.issued_at_ms<session.issued)throw Error('recovery attestation predates receiver session');
    const {checkpoint,snapshot}=verifyEncryptedRecovery(bundle,{...this.#trust,challenge,now:session.now});
    const now=this.#time();if(now<session.now||now>=session.expires||now>=bundle.attestation.expires_at_ms)throw Error('receiver lease expired or clock regressed');
    const view={storeId:checkpoint.store_id,read:()=>this.#current(),readSnapshot:()=>({checkpoint,snapshot})};
    return restoreExecutor(path,view,{expectedCheckpoint:checkpoint,policy:this.#trust.policy});
  }
}
