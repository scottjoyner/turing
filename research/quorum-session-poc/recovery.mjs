// Recovery-capable local witness. A single witness transaction retains both the
// checkpoint and exact logical state. Trusted storage; not consensus or encryption.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync,unlinkSync} from 'node:fs';
import {canonicalCheckpoint,checkpointFromSnapshot,stateCheckpoint} from './checkpoint.mjs';
import {validatePolicy,canonicalFloor} from './quorum.mjs';
import {membershipDigest} from './execution.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const MAX_SNAPSHOT=34*1024*1024;
export class RecoverableCheckpointWitness {
  #db;#id;
  static create(path,id){return new RecoverableCheckpointWitness(path,id,true);}
  static open(path,id){return new RecoverableCheckpointWitness(path,id,false);}
  constructor(path,id,create){
    if(!hex(id))throw Error('invalid checkpoint store identity');this.#id=id;
    if(create)closeSync(openSync(path,'wx',0o600));else if(!statSync(path).isFile())throw Error('not a recovery witness file');
    this.#db=new DatabaseSync(path);
    try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      if(create){this.#db.exec('CREATE TABLE recovery(id INTEGER PRIMARY KEY CHECK(id=1),store_id TEXT NOT NULL,checkpoint TEXT,snapshot TEXT) STRICT;');this.#db.prepare('INSERT INTO recovery VALUES(1,?,NULL,NULL)').run(id);}
      this.read();
    }catch(e){this.#db.close();throw e;}
  }
  get storeId(){return this.#id;}
  close(){this.#db.close();}
  #row(){const r=this.#db.prepare('SELECT store_id,checkpoint,length(CAST(snapshot AS BLOB)) AS bytes FROM recovery WHERE id=1').get();if(!r||r.store_id!==this.#id)throw Error('recovery witness identity mismatch');if(r.checkpoint===null){if(r.bytes!==null)throw Error('invalid empty recovery witness');return null;}if(r.checkpoint.length>512||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>MAX_SNAPSHOT)throw Error('invalid recovery witness state');const c=canonicalCheckpoint(JSON.parse(r.checkpoint));if(c.store_id!==this.#id)throw Error('recovery witness identity mismatch');return c;}
  read(){return this.#row();}
  readSnapshot(){
    this.#db.exec('BEGIN');try{const checkpoint=this.#row();if(!checkpoint)throw Error('empty recovery witness');const snapshot=JSON.parse(this.#db.prepare('SELECT snapshot FROM recovery WHERE id=1').get().snapshot);if(!same(checkpointFromSnapshot(snapshot),checkpoint))throw Error('recovery snapshot commitment mismatch');this.#db.exec('COMMIT');return {checkpoint,snapshot};}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e;}
  }
  compareAndSwap(expected,next,snapshot){
    const e=expected===null?null:canonicalCheckpoint(expected),n=canonicalCheckpoint(next);
    if(n.store_id!==this.#id||n.sequence!==(e===null?1:e.sequence+1)||(e!==null&&(e.store_id!==this.#id||e.sha256===n.sha256)))throw Error('invalid checkpoint successor');
    if(!same(checkpointFromSnapshot(snapshot),n))throw Error('recovery snapshot commitment mismatch');
    const bytes=JSON.stringify(snapshot);if(Buffer.byteLength(bytes)>MAX_SNAPSHOT)throw Error('recovery snapshot exceeds limit');
    this.#db.exec('BEGIN IMMEDIATE');try{if(!same(this.#row(),e))throw Error('external checkpoint CAS conflict');this.#db.prepare('UPDATE recovery SET checkpoint=?,snapshot=? WHERE id=1').run(JSON.stringify(n),bytes);this.#db.exec('COMMIT');}catch(err){try{this.#db.exec('ROLLBACK')}catch{}throw err;}
  }
}
// Offline recovery into an exclusively created NEW path. No re-anchoring,
// witness mutation, or destructive overwrite of an existing executor.
export function restoreExecutor(path,witness,{expectedCheckpoint,policy}){
  const expected=canonicalCheckpoint(expectedCheckpoint),p=validatePolicy(policy);
  if(witness.storeId!==expected.store_id)throw Error('recovery witness identity mismatch');
  const {checkpoint,snapshot}=witness.readSnapshot();
  if(!same(checkpoint,expected)||!same(checkpointFromSnapshot(snapshot),expected))throw Error('recovery checkpoint mismatch');
  const row=snapshot.tables.state[0];
  if(row.id!==1||row.policy!==membershipDigest(p)||!same(canonicalFloor(JSON.parse(row.floor)),p.floor))throw Error('recovery authority pin mismatch');
  closeSync(openSync(path,'wx',0o600));let db;
  try{
    db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;');
    db.exec(`CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1), policy TEXT NOT NULL, floor TEXT NOT NULL, last_ms INTEGER NOT NULL) STRICT;
      CREATE TABLE pending(challenge TEXT PRIMARY KEY, issued INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;
      CREATE TABLE bound(challenge TEXT PRIMARY KEY REFERENCES pending(challenge) ON DELETE CASCADE, job_id TEXT NOT NULL UNIQUE, request TEXT NOT NULL, salt TEXT NOT NULL, request_sha256 TEXT NOT NULL) STRICT;
      CREATE TABLE completed(job_id TEXT PRIMARY KEY, receipt TEXT NOT NULL) STRICT;
      CREATE TABLE checkpoint_meta(id INTEGER PRIMARY KEY CHECK(id=1),store_id TEXT NOT NULL,sequence INTEGER NOT NULL) STRICT;`);
    db.prepare('INSERT INTO checkpoint_meta VALUES(1,?,?)').run(expected.store_id,expected.sequence);
    for(const [table,count] of [['state',4],['pending',3],['bound',5],['completed',2]]){const insert=db.prepare(`INSERT INTO ${table} VALUES(${Array(count).fill('?').join(',')})`);for(const r of snapshot.tables[table])insert.run(...Object.values(r));}
    if(!same(stateCheckpoint(db),expected)||!same(witness.read(),expected))throw Error('recovery checkpoint mismatch');
    db.exec('COMMIT');db.close();db=null;
    // Normal gate open rechecks the independently retained current commitment.
    if(!same(witness.read(),expected))throw Error('witness advanced during recovery');
    return expected;
  }catch(e){try{db?.close()}catch{}try{unlinkSync(path)}catch{}throw e;}
}
