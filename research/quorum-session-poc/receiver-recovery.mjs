// Offline forward reconciliation of receiver state, no witness reset or overwrite.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync,unlinkSync} from 'node:fs';
import {canonicalCheckpoint} from './checkpoint.mjs';
import {receiverCheckpointFromSnapshot,receiverCheckpoint} from './receiver-anchor.mjs';
import {receiverTrust} from './receiver.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const MAX=32768;
export class RecoverableReceiverWitness {
  #db;#id;
  static create(path,id){return new RecoverableReceiverWitness(path,id,true);}
  static open(path,id){return new RecoverableReceiverWitness(path,id,false);}
  constructor(path,id,create){
    if(!hex(id))throw Error('invalid receiver witness identity');this.#id=id;
    if(create)closeSync(openSync(path,'wx',0o600));else if(!statSync(path).isFile())throw Error('not a receiver witness file');
    this.#db=new DatabaseSync(path);
    try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      if(create){this.#db.exec('CREATE TABLE receiver_recovery(id INTEGER PRIMARY KEY CHECK(id=1),store_id TEXT NOT NULL,checkpoint TEXT,snapshot TEXT) STRICT;');this.#db.prepare('INSERT INTO receiver_recovery VALUES(1,?,NULL,NULL)').run(id);}
      this.read();
    }catch(e){this.#db.close();throw e;}
  }
  get storeId(){return this.#id;}
  close(){this.#db.close();}
  read(){const r=this.#db.prepare('SELECT store_id,checkpoint,length(CAST(snapshot AS BLOB)) AS bytes FROM receiver_recovery WHERE id=1').get();if(!r||r.store_id!==this.#id)throw Error('receiver witness identity mismatch');if(r.checkpoint===null){if(r.bytes!==null)throw Error('invalid empty receiver witness');return null;}if(r.checkpoint.length>512||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>MAX)throw Error('invalid receiver witness state');const c=canonicalCheckpoint(JSON.parse(r.checkpoint));if(c.store_id!==this.#id)throw Error('receiver witness identity mismatch');return c;}
  readSnapshot(){this.#db.exec('BEGIN');try{const checkpoint=this.read();if(!checkpoint)throw Error('empty receiver witness');const snapshot=JSON.parse(this.#db.prepare('SELECT snapshot FROM receiver_recovery WHERE id=1').get().snapshot);if(!same(receiverCheckpointFromSnapshot(snapshot),checkpoint))throw Error('receiver snapshot commitment mismatch');this.#db.exec('COMMIT');return {checkpoint,snapshot};}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e;}}
  compareAndSwap(expected,next,snapshot){
    const e=expected===null?null:canonicalCheckpoint(expected),n=canonicalCheckpoint(next);
    if(n.store_id!==this.#id||n.sequence!==(e===null?1:e.sequence+1)||(e!==null&&(e.store_id!==this.#id||e.sha256===n.sha256)))throw Error('invalid receiver checkpoint successor');
    if(!same(receiverCheckpointFromSnapshot(snapshot),n))throw Error('receiver snapshot commitment mismatch');
    const bytes=JSON.stringify(snapshot);if(Buffer.byteLength(bytes)>MAX)throw Error('receiver snapshot limit');
    this.#db.exec('BEGIN IMMEDIATE');try{if(!same(this.read(),e))throw Error('receiver witness CAS conflict');this.#db.prepare('UPDATE receiver_recovery SET checkpoint=?,snapshot=? WHERE id=1').run(JSON.stringify(n),bytes);this.#db.exec('COMMIT');}catch(err){try{this.#db.exec('ROLLBACK')}catch{}throw err;}
  }
}
export function restoreReceiver(path,witness,{expectedReceiverCheckpoint,trust,readCurrent}){
  const expected=canonicalCheckpoint(expectedReceiverCheckpoint),{normalized,digest}=receiverTrust(trust);
  if(witness.storeId!==expected.store_id||expected.store_id===normalized.expectedCheckpoint.store_id)throw Error('receiver recovery witness identity mismatch');
  if(typeof readCurrent!=='function')throw Error('trusted execution checkpoint reader required');
  const current=()=>{if(!same(canonicalCheckpoint(readCurrent()),normalized.expectedCheckpoint))throw Error('receiver current checkpoint mismatch');if(!same(witness.read(),expected))throw Error('receiver recovery checkpoint mismatch');};
  current();const {checkpoint,snapshot}=witness.readSnapshot();
  if(!same(checkpoint,expected)||!same(receiverCheckpointFromSnapshot(snapshot),expected))throw Error('receiver recovery checkpoint mismatch');
  if(snapshot.state.pin!==digest)throw Error('receiver recovery trust mismatch');
  closeSync(openSync(path,'wx',0o600));let db;
  try{db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN IMMEDIATE;');
    db.exec('CREATE TABLE receiver(id INTEGER PRIMARY KEY CHECK(id=1),pin TEXT NOT NULL,last_ms INTEGER NOT NULL) STRICT; CREATE TABLE pending(challenge TEXT PRIMARY KEY,issued INTEGER NOT NULL,expires INTEGER NOT NULL) STRICT; CREATE TABLE receiver_anchor(id INTEGER PRIMARY KEY CHECK(id=1),store_id TEXT NOT NULL,sequence INTEGER NOT NULL) STRICT;');
    db.prepare('INSERT INTO receiver VALUES(1,?,?)').run(snapshot.state.pin,snapshot.state.last_ms);db.prepare('INSERT INTO receiver_anchor VALUES(1,?,?)').run(expected.store_id,expected.sequence);
    const insert=db.prepare('INSERT INTO pending VALUES(?,?,?)');for(const r of snapshot.pending)insert.run(r.challenge,r.issued,r.expires);
    if(!same(receiverCheckpoint(db),expected))throw Error('receiver reconstructed commitment mismatch');current();db.exec('COMMIT');db.close();db=null;current();return expected;
  }catch(e){try{db?.close()}catch{}try{unlinkSync(path)}catch{}throw e;}
}
