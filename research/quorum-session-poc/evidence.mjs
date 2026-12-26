// Q17 local evidence index. No native SensorGraph writes or authorization.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {rootDigest} from './quorum.mjs';
import {verifiedReuseLink,reuseIdentity} from './reuse.mjs';
import {journalRequest} from './journal.mjs';
export const EVIDENCE_LIMITS=Object.freeze({rows:64,bytes:196608});
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=(domain,v)=>createHash('sha256').update(domain+'\0').update(JSON.stringify(v)).digest('hex');
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
function config(p){if(!exact(p,['root_sha256','kernel_sha256'])||!hex(p.root_sha256)||!hex(p.kernel_sha256))throw Error('invalid evidence store pin');return {root_sha256:p.root_sha256,kernel_sha256:p.kernel_sha256};}
// Parsed, bounded plain-data input only; host owns the upstream byte limit.
function checked(bundle,trust,pin){
  if(rootDigest(trust.policy.root)!==pin.root_sha256)throw Error('evidence root mismatch');
  if(!exact(bundle,['journal','query','receipt','link']))throw Error('invalid evidence bundle fields');
  const bytes=JSON.stringify(bundle);if(Buffer.byteLength(bytes)>EVIDENCE_LIMITS.bytes)throw Error('evidence bundle limit');
  const b=JSON.parse(bytes),link=verifiedReuseLink(b.journal,b.query,trust,b.receipt,pin.kernel_sha256);
  if(!isDeepStrictEqual(b.link,link))throw Error('evidence link mismatch');
  return {bytes,link};
}
// Every projected ID is scope-separated; a candidate link is not execution attestation.
function projection(link,root){
  const s=link.source;
  const node=(kind,digest)=>({id:hash('turing.evidence-node.v1',{root,kind,digest}),kind,digest});
  const [receipt,request,result,source,journal,floor]=[node('receipt',link.receipt_sha256),node('request',link.request_sha256),node('result',link.result_sha256),node('reuse_candidate',s.reuse_sha256),node('journal',s.journal_sha256),node('authority_receipt',s.floor.receipt_sha256)];
  const edge=(a,relation,b)=>({id:hash('turing.evidence-edge.v1',{from:a.id,relation,to:b.id}),from:a.id,relation,to:b.id});
  return {schema:'turing.evidence-projection.v1',root_sha256:root,trust:'historically-verified-candidate',nodes:[receipt,request,result,source,journal,floor],edges:[edge(receipt,'binds_request',request),edge(receipt,'binds_result',result),edge(receipt,'candidate_compatibility',source),edge(request,'derived_from',journal),edge(receipt,'binds_floor_receipt',floor)]};
}
export function verifyEvidence(bundle,trust,pins){const p=config(pins),{link}=checked(bundle,trust,p);return {link,graph:projection(link,p.root_sha256)};}
// Separate read-only comparison, not a freshness certificate or admission decision.
export function compareEvidence(bundle,historicalTrust,currentJournal,currentQuery,currentTrust,pins){
  const p=config(pins),{link}=checked(bundle,historicalTrust,p);
  if(rootDigest(currentTrust.policy.root)!==p.root_sha256)throw Error('current evidence root mismatch');
  const current=reuseIdentity(journalRequest(currentJournal,currentQuery,currentTrust),currentTrust.policy,p.kernel_sha256);
  return {status:current.reuse_sha256===link.source.reuse_sha256?'MATCHES_SUPPLIED_PINS':'CHANGED',historical:link.source.reuse_sha256,current:current.reuse_sha256,authorizes_execution:false};
}
export class EvidenceIndex{
  #db;#pin;
  static create(path,pins){return new EvidenceIndex(path,pins,true);}
  static open(path,pins){return new EvidenceIndex(path,pins,false);}
  constructor(path,pins,create){
    this.#pin=config(pins);
    if(create)closeSync(openSync(path,'wx',0o600));else if(!statSync(path).isFile())throw Error('not an evidence file');
    this.#db=new DatabaseSync(path);
    try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      if(create){this.#db.exec('BEGIN IMMEDIATE; CREATE TABLE meta(id INTEGER PRIMARY KEY CHECK(id=1),pin TEXT NOT NULL) STRICT; CREATE TABLE evidence(receipt TEXT PRIMARY KEY,job TEXT NOT NULL UNIQUE,bundle TEXT NOT NULL) STRICT;');this.#db.prepare('INSERT INTO meta VALUES(1,?)').run(JSON.stringify(this.#pin));this.#db.exec('COMMIT');}
      this.#check();
    }catch(e){this.#db.close();throw e;}
  }
  close(){this.#db.close();}
  #check(){const m=this.#db.prepare('SELECT pin FROM meta WHERE id=1').get();if(!m||m.pin!==JSON.stringify(this.#pin))throw Error('evidence store pin mismatch');const n=this.#db.prepare('SELECT count(*) AS n FROM evidence').get().n;if(n>EVIDENCE_LIMITS.rows)throw Error('evidence row limit');return n;}
  #tx(fn){this.#db.exec('BEGIN IMMEDIATE');try{const r=fn(this.#check());this.#db.exec('COMMIT');return r;}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e;}}
  #load(id,trust){const m=this.#db.prepare('SELECT receipt,job,length(CAST(bundle AS BLOB)) AS bytes FROM evidence WHERE receipt=?').get(id);if(!m)throw Error('unknown evidence receipt');if(m.bytes>EVIDENCE_LIMITS.bytes)throw Error('stored evidence byte limit');const b=JSON.parse(this.#db.prepare('SELECT bundle FROM evidence WHERE receipt=?').get(id).bundle),{link}=checked(b,trust,this.#pin);if(link.receipt_sha256!==m.receipt||link.job_id!==m.job)throw Error('stored evidence identity mismatch');return link;}
  import(bundle,trust){
    const {bytes,link}=checked(bundle,trust,this.#pin);
    return this.#tx(n=>{const old=this.#db.prepare('SELECT receipt FROM evidence WHERE job=?').get(link.job_id);
      if(old){if(old.receipt!==link.receipt_sha256)throw Error('evidence job conflict');const saved=this.#load(old.receipt,trust);if(!isDeepStrictEqual(saved,link))throw Error('evidence link conflict');return {status:'EXISTS',link:saved,graph:projection(saved,this.#pin.root_sha256)};}
      if(n>=EVIDENCE_LIMITS.rows)throw Error('evidence capacity');
      this.#db.prepare('INSERT INTO evidence VALUES(?,?,?)').run(link.receipt_sha256,link.job_id,bytes);return {status:'INSERTED',link,graph:projection(link,this.#pin.root_sha256)};
    });
  }
  read(receipt,trust){if(!hex(receipt))throw Error('invalid evidence receipt identity');return this.#tx(()=>{const link=this.#load(receipt,trust);return {link,graph:projection(link,this.#pin.root_sha256)};});}
  count(){return this.#tx(n=>n);}
}
