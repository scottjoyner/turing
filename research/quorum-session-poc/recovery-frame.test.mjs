import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdtempSync,rmSync,existsSync,writeFileSync,createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DurableQuorumGate} from './durable.mjs';
import {RecoverableCheckpointWitness} from './recovery.mjs';
import {anchorBytes,rootDigest} from './quorum.mjs';
import {exportEncryptedRecovery,verifyEncryptedRecovery} from './encrypted-recovery.mjs';
import {encodeRecoveryFrame,decodeRecoveryFrame,restoreFramedExecutor,FRAME_LIMITS} from './recovery-frame.mjs';
import {Readable} from 'node:stream';
const keys=Array.from({length:5},()=>generateKeyPairSync('ed25519')),pub=k=>k.publicKey.export({format:'jwk'}).x;
const root={authority_id:'authority',public_key_base64url:pub(keys[0]),network_id:'net',tenant_id:'tenant',namespace_id:'world',registry_id:'reg',contract_id:'contract'};
const floor={generation:2,receipt_sha256:'a'.repeat(64),contract_ref:{registry_id:'reg',contract_id:'contract',version:1,digest_sha256:'b'.repeat(64)}};
const policy={root,floor,pins:keys.slice(1,4).map((k,i)=>({witness_id:'witness-'+i,public_key_base64url:pub(k)})),threshold:2};
const recipientKeys=generateKeyPairSync('x25519');
const recipient={recipient_id:'recipient-a',public_key_base64url:pub(recipientKeys)};
const pin={signer_id:'recovery-a',public_key_base64url:pub(keys[4])};
const n=i=>i.toString(16).padStart(32,'0');
const job={schema:'turing.reachability.v1',job_id:n(100),nodes:[n(1),n(2)],edges:[[n(1),n(2)]],roots:[n(1)],max_hops:1};
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'signed-recovery-')),path=join(dir,'executor.db'),dest=join(dir,'restored.db'),w=RecoverableCheckpointWitness.create(join(dir,'witness.db'),'f'.repeat(64)),g=DurableQuorumGate.create(path,policy,{clock:()=>10000,witness:w});t.after(()=>{g.close();w.close();rmSync(dir,{recursive:true,force:true});});const challenge=randomBytes(32).toString('hex'),options={pin,privateKey:keys[4].privateKey,policy,challenge,now:10000};const capture=()=>{const bundle=exportEncryptedRecovery(w,{...options,recipient});return {bundle,trust:{pin,policy,challenge,now:10000,expectedCheckpoint:w.read(),recipient,recipientPrivateKey:recipientKeys.privateKey}};};return {g,w,dest,witnessPath:join(dir,'witness.db'),options,capture};}
function votes(s){return [0,1].map(i=>{const a={schema:'turing.authority-witness.v1',witness_id:policy.pins[i].witness_id,root_sha256:rootDigest(root),floor:s.floor,challenge:s.challenge,issued_at_ms:s.issued_at_ms,expires_at_ms:s.expires_at_ms,signature_base64url:''};a.signature_base64url=sign(null,anchorBytes(a),keys[i+1].privateKey).toString('base64url');return a;});}
const enc=b=>encodeRecoveryFrame(b);
const dec=b=>decodeRecoveryFrame([b]);
function raw(meta,c){const p=Buffer.alloc(12);p.write('TQR1');p.writeUInt32BE(meta.length,4);p.writeUInt32BE(c.length,8);return Buffer.concat([p,meta,c]);}
function meta(b){return JSON.stringify({header:b.header,attestation:b.attestation,tag:b.tag});}
test('framed recovery restores committed result',async t=>{const f=fixture(t),s=f.g.issueExecution(job),r=f.g.executeBound(s.challenge,votes(s)),{bundle,trust}=f.capture();const frame=enc(bundle);await restoreFramedExecutor(f.dest,Readable.from([frame.subarray(0,5),frame.subarray(5,19),frame.subarray(19)]),trust,{clock:()=>10000});const h=DurableQuorumGate.open(f.dest,policy,{clock:()=>10000,witness:f.w});try{assert.deepEqual(h.lookupExecution(job),r);assert.throws(()=>h.executeBound(s.challenge,votes(s)),/consumed/);}finally{h.close();}});
test('single-byte fragmented transfer verifies identically',async t=>{const {bundle,trust}=fixture(t).capture();const frame=enc(bundle);const b=await decodeRecoveryFrame(Array.from(frame,x=>Uint8Array.of(x)));assert.deepEqual(verifyEncryptedRecovery(b,trust),verifyEncryptedRecovery(bundle,trust));});
test('all proper frame prefixes rejected',async t=>{const frame=enc(fixture(t).capture().bundle);for(let i=1;i<frame.length;i++)await assert.rejects(dec(frame.subarray(0,i)),/truncated/);});
test('empty input and trailing byte rejected',async t=>{const frame=enc(fixture(t).capture().bundle);await assert.rejects(decodeRecoveryFrame([]),/truncated/);await assert.rejects(dec(Buffer.concat([frame,Buffer.from([0])])),/trailing/);await assert.rejects(decodeRecoveryFrame([frame,Buffer.from([0])]),/trailing/);});
test('concatenated frames rejected',async t=>{const frame=enc(fixture(t).capture().bundle);await assert.rejects(dec(Buffer.concat([frame,frame])),/trailing/);});
test('wrong magic and lengths rejected before next chunk',async()=>{for(const [magic,ml,cl] of [['BAD!',1,1],['TQR1',0,1],['TQR1',FRAME_LIMITS.metadata+1,1],['TQR1',1,0],['TQR1',1,FRAME_LIMITS.ciphertext+1]]){const p=Buffer.alloc(12);p.write(magic);p.writeUInt32BE(ml,4);p.writeUInt32BE(cl,8);let read=false;async function* chunks(){yield p;read=true;yield Buffer.from([1]);}await assert.rejects(decodeRecoveryFrame(chunks()),/magic|length/);assert.equal(read,false);}});
test('host ciphertext limit enforced at both ends',async t=>{const {bundle}=fixture(t).capture();assert.throws(()=>encodeRecoveryFrame(bundle,{maxCiphertext:1}),/limit/);await assert.rejects(decodeRecoveryFrame([enc(bundle)],{maxCiphertext:1}),/limit/);await assert.rejects(decodeRecoveryFrame([],{maxCiphertext:Infinity}),/trusted/);});
test('metadata duplicate decoded keys refused',async t=>{const {bundle}=fixture(t).capture();const m=meta(bundle).replace('{','{"t\\u0061g":"evil",');await assert.rejects(dec(raw(Buffer.from(m),bundle.ciphertext)),/duplicate/);});
test('metadata malformed UTF-8 and BOM refused',async t=>{const {bundle}=fixture(t).capture();for(const m of [Buffer.from([0xc0,0xaf]),Buffer.from('\ufeff'+meta(bundle))])await assert.rejects(dec(raw(m,bundle.ciphertext)));});
test('metadata injected trust fields refused',async t=>{const {bundle}=fixture(t).capture();const m=JSON.parse(meta(bundle));m.policy={threshold:1};await assert.rejects(dec(raw(Buffer.from(JSON.stringify(m)),bundle.ciphertext)),/fields/);});
test('metadata attestation payload count mismatch refused before ciphertext read',async t=>{const {bundle}=fixture(t).capture();const m=JSON.parse(meta(bundle));m.attestation.payload_bytes++;const frame=raw(Buffer.from(JSON.stringify(m)),bundle.ciphertext);let read=false;async function* chunks(){yield frame.subarray(0,frame.length-bundle.ciphertext.length);read=true;yield bundle.ciphertext;}await assert.rejects(decodeRecoveryFrame(chunks()),/payload length/);assert.equal(read,false);});
test('invalid tag and header schema refused',async t=>{const {bundle}=fixture(t).capture();for(const m of [{...JSON.parse(meta(bundle)),tag:'A'.repeat(21)+'B'},{...JSON.parse(meta(bundle)),header:{...bundle.header,schema:'other'}}])await assert.rejects(dec(raw(Buffer.from(JSON.stringify(m)),bundle.ciphertext)),/metadata/);});
test('string and empty chunks refused',async()=>{for(const x of ['TQR1',Buffer.alloc(0),123])await assert.rejects(decodeRecoveryFrame([x]),/chunk/);});
test('ciphertext tampering refuses destination creation',async t=>{const f=fixture(t),{bundle,trust}=f.capture(),frame=enc(bundle);frame[frame.length-1]^=1;await assert.rejects(restoreFramedExecutor(f.dest,[frame],trust,{clock:()=>10000}),/authenticate/);assert.equal(existsSync(f.dest),false);});
test('framed signature does not override independent trust pin',async t=>{const f=fixture(t),{bundle,trust}=f.capture();await assert.rejects(restoreFramedExecutor(f.dest,[enc(bundle)],{...trust,challenge:'0'.repeat(64)},{clock:()=>10000}),/challenge/);assert.equal(existsSync(f.dest),false);});
test('sender trailing garbage refuses destination before decryption',async t=>{const f=fixture(t),{bundle,trust}=f.capture();await assert.rejects(restoreFramedExecutor(f.dest,[enc(bundle),Buffer.of(1)],trust,{clock:()=>10000}),/trailing/);assert.equal(existsSync(f.dest),false);});
test('lease checked after transfer EOF, not at request initiation',async t=>{const f=fixture(t),{bundle,trust}=f.capture();let now=10000;async function* slow(){yield enc(bundle);now=bundle.attestation.expires_at_ms;}await assert.rejects(restoreFramedExecutor(f.dest,slow(),trust,{clock:()=>now}),/lease/);assert.equal(existsSync(f.dest),false);});
test('invalid trusted clock never creates destination',async t=>{const f=fixture(t),{bundle,trust}=f.capture();await assert.rejects(restoreFramedExecutor(f.dest,[enc(bundle)],trust,{clock:()=>NaN}),/clock/);assert.equal(existsSync(f.dest),false);});
test('real file stream with small read buffer restores exact checkpoint',async t=>{const f=fixture(t),{bundle,trust}=f.capture(),file=f.dest+'.frame';writeFileSync(file,enc(bundle));assert.deepEqual(await restoreFramedExecutor(f.dest,createReadStream(file,{highWaterMark:17}),trust,{clock:()=>10000}),f.w.read());});
test('chunk count is bounded even for valid-length frames',async t=>{const {bundle}=fixture(t).capture();const bytes=Buffer.alloc(FRAME_LIMITS.chunks+1);const m=JSON.parse(meta(bundle));m.attestation.payload_bytes=bytes.length;const frame=raw(Buffer.from(JSON.stringify(m)),bytes);let count=0;async function* fragments(){for(const x of frame){count++;yield Buffer.of(x);}}await assert.rejects(decodeRecoveryFrame(fragments()),/chunk limit/);assert.equal(count,FRAME_LIMITS.chunks+1);});
