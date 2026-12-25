// Reference external checkpoint witness. Its file must be retained independently
// of the executor database; this is not a network service or a consensus log.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function canonicalCheckpoint(c){
  if(!c||Object.keys(c).length!==3||!hex(c.store_id)||!Number.isSafeInteger(c.sequence)||c.sequence<1||!hex(c.sha256))throw Error('invalid execution checkpoint');
  return {store_id:c.store_id,sequence:c.sequence,sha256:c.sha256};
}
export class LocalCheckpointWitness{
  #db; #id;
  static create(path,id){return new LocalCheckpointWitness(path,id,true);}
  static open(path,id){return new LocalCheckpointWitness(path,id,false);}
  constructor(path,id,create){
    if(!hex(id))throw Error('invalid checkpoint store identity');this.#id=id;
    if(create)closeSync(openSync(path,'wx',0o600));else if(!statSync(path).isFile())throw Error('not a checkpoint file');
    this.#db=new DatabaseSync(path);
    try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      if(create)this.#db.exec('CREATE TABLE witness(id INTEGER PRIMARY KEY CHECK(id=1), store_id TEXT NOT NULL, checkpoint TEXT) STRICT;');
      if(create)this.#db.prepare('INSERT INTO witness VALUES(1,?,NULL)').run(id);
      this.read();
    }catch(e){this.#db.close();throw e;}
  }
  get storeId(){return this.#id;}
  close(){this.#db.close();}
  read(){const r=this.#db.prepare('SELECT store_id,checkpoint FROM witness WHERE id=1').get();if(!r||r.store_id!==this.#id)throw Error('checkpoint witness identity mismatch');if(r.checkpoint===null)return null;if(r.checkpoint.length>512)throw Error('invalid checkpoint witness state');const c=canonicalCheckpoint(JSON.parse(r.checkpoint));if(c.store_id!==this.#id)throw Error('checkpoint witness identity mismatch');return c;}
  compareAndSwap(expected,next){
    const e=expected===null?null:canonicalCheckpoint(expected),n=canonicalCheckpoint(next);
    if(n.store_id!==this.#id||n.sequence!==(e===null?1:e.sequence+1)||(e!==null&&(e.store_id!==this.#id||e.sha256===n.sha256)))throw Error('invalid checkpoint successor');
    this.#db.exec('BEGIN IMMEDIATE');try{if(!same(this.read(),e))throw Error('external checkpoint CAS conflict');this.#db.prepare('UPDATE witness SET checkpoint=? WHERE id=1').run(JSON.stringify(n));this.#db.exec('COMMIT');}catch(err){try{this.#db.exec('ROLLBACK')}catch{}throw err;}
  }
}
// Exact persisted rows, not just completed receipts. Include pending challenges,
// bound request bytes, clock and authority floor to detect same-floor rollback.
const TABLES=[['state',1,'id',['id','policy','floor','last_ms']],['pending',128,'challenge',['challenge','issued','expires']],['bound',128,'challenge',['challenge','job_id','request','salt','request_sha256']],['completed',128,'job_id',['job_id','receipt']]];
export function captureCheckpoint(db){
  const meta=db.prepare('SELECT store_id,sequence FROM checkpoint_meta WHERE id=1').get();
  if(!meta)throw Error('missing execution checkpoint metadata');
  const tables={};
  for(const [table,max,order,columns] of TABLES){
    tables[table]=db.prepare(`SELECT * FROM ${table} ORDER BY ${order} LIMIT ${max+1}`).all();
  }
  return {store_id:meta.store_id,sequence:meta.sequence,tables};
}
export function checkpointFromSnapshot(s){
  if(!s||Object.keys(s).length!==3||!hex(s.store_id)||!Number.isSafeInteger(s.sequence)||s.sequence<1||!s.tables||Object.keys(s.tables).length!==TABLES.length)throw Error('invalid checkpoint snapshot');
  const h=createHash('sha256').update('turing.execution-store.v1\0').update(JSON.stringify([s.store_id,s.sequence]));
  for(const [table,max,order,columns] of TABLES){
    const rows=s.tables[table];
    if(!Array.isArray(rows)||rows.length>max||(table==='state'&&rows.length!==1))throw Error('checkpoint row limit');
    let prior;
    for(const r of rows){
      if(!r||Object.keys(r).join(',')!==columns.join(',')||Object.values(r).some(v=>typeof v!=='string'&&!(Number.isSafeInteger(v)&&v>=0))||(prior!==undefined&&r[order]<=prior))throw Error('invalid checkpoint row');
      prior=r[order];
    }
    const bytes=JSON.stringify(rows);if(Buffer.byteLength(bytes)>8*1024*1024)throw Error('checkpoint byte limit');
    h.update(JSON.stringify([table,bytes]));
  }
  return canonicalCheckpoint({store_id:s.store_id,sequence:s.sequence,sha256:h.digest('hex')});
}
export function stateCheckpoint(db){return checkpointFromSnapshot(captureCheckpoint(db));}
