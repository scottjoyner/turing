// Independent receiver-state anchor. Same checkpoint shape as Q6, separate domain.
// The trusted host must provision and retain this witness independently of execution.
import {createHash} from 'node:crypto';
import {canonicalCheckpoint} from './checkpoint.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function receiverCheckpoint(db){
  const meta=db.prepare('SELECT store_id,sequence FROM receiver_anchor WHERE id=1').get();
  const state=db.prepare('SELECT pin,last_ms FROM receiver WHERE id=1').get();
  const rows=db.prepare('SELECT challenge,issued,expires FROM pending ORDER BY challenge LIMIT 129').all();
  if(!meta||!state||!hex(state.pin)||!uint(state.last_ms)||rows.length>128||rows.some(r=>!hex(r.challenge)||!uint(r.issued)||!uint(r.expires)||r.expires-r.issued!==30000||r.issued>state.last_ms))throw Error('invalid receiver checkpoint state');
  const sha256=createHash('sha256').update('turing.receiver-state.v1\0').update(JSON.stringify({store_id:meta.store_id,sequence:meta.sequence,state:{pin:state.pin,last_ms:state.last_ms},pending:rows.map(r=>({challenge:r.challenge,issued:r.issued,expires:r.expires}))})).digest('hex');
  return canonicalCheckpoint({...meta,sha256});
}
export class ReceiverAnchor{
  #db;#witness;#id;
  constructor(db,witness,executionStoreId){
    this.#db=db;this.#witness=witness;
    if(witness!==undefined){const id=witness?.storeId;if(!hex(id)||id===executionStoreId||typeof witness.read!=='function'||typeof witness.compareAndSwap!=='function')throw Error('independent receiver witness required');this.#id=id;}
  }
  #exists(){return !!this.#db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='receiver_anchor'").get();}
  initialize(){
    if(!this.#witness)return;
    if(this.#witness.read()!==null)throw Error('receiver witness already initialized');
    this.#db.exec('CREATE TABLE receiver_anchor(id INTEGER PRIMARY KEY CHECK(id=1),store_id TEXT NOT NULL,sequence INTEGER NOT NULL) STRICT;');
    this.#db.prepare('INSERT INTO receiver_anchor VALUES(1,?,1)').run(this.#id);
    const next=receiverCheckpoint(this.#db);this.#witness.compareAndSwap(null,next);this.verify();
  }
  verify(){
    const exists=this.#exists();
    if(!this.#witness){if(exists)throw Error('receiver witness required for anchored database');return null;}
    if(!exists)throw Error('receiver anchor metadata missing; no implicit migration');
    const local=receiverCheckpoint(this.#db),remote=this.#witness.read();
    if(local.store_id!==this.#id||remote===null||!same(local,canonicalCheckpoint(remote)))throw Error('receiver checkpoint mismatch');
    return local;
  }
  // Called inside the receiver write transaction. Advance independently first.
  // If either commit fails or is ambiguous, normal admission requires equality.
  advance(prior){
    if(!prior)return;
    if(same(receiverCheckpoint(this.#db),prior)){this.verify();return;}
    if(prior.sequence===Number.MAX_SAFE_INTEGER)throw Error('receiver checkpoint sequence exhausted');
    this.#db.prepare('UPDATE receiver_anchor SET sequence=? WHERE id=1').run(prior.sequence+1);
    const next=receiverCheckpoint(this.#db);this.#witness.compareAndSwap(prior,next);this.verify();
  }
}
