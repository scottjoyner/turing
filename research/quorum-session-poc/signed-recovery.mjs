// Signed transfer of Q7 logical recovery state. No network, key storage or ledger.
import {createHash,createPublicKey,sign,verify} from 'node:crypto';
import {canonicalCheckpoint,checkpointFromSnapshot} from './checkpoint.mjs';
import {canonicalFloor,validatePolicy} from './quorum.mjs';
import {membershipDigest} from './execution.mjs';
import {restoreExecutor} from './recovery.mjs';
const MAX=34*1024*1024,TTL=30000;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=x=>createHash('sha256').update(x).digest('hex');
const exact=(v,fields)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==fields.length||fields.some(k=>!Object.hasOwn(v,k)))throw Error('invalid recovery fields');};
function decode(v,n){if(typeof v!=='string'||v.length!==Math.ceil(n*8/6)||!(/^[A-Za-z0-9_-]+$/).test(v))throw Error('invalid recovery encoding');const b=Buffer.from(v,'base64url');if(b.length!==n||b.toString('base64url')!==v)throw Error('noncanonical recovery encoding');return b;}
function pinKey(pin,p){exact(pin,['signer_id','public_key_base64url']);if(typeof pin.signer_id!=='string'||!(/^[a-z0-9][a-z0-9._:-]{0,127}$/).test(pin.signer_id))throw Error('invalid recovery signer');if([p.root.public_key_base64url,...p.pins.map(x=>x.public_key_base64url)].includes(pin.public_key_base64url))throw Error('recovery signer must use separate key');return createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),decode(pin.public_key_base64url,32)]),format:'der',type:'spki'});}
function body(a){exact(a,['schema','signer_id','checkpoint','policy_sha256','floor','challenge','issued_at_ms','expires_at_ms','payload_sha256','payload_bytes','signature_base64url']);return {schema:a.schema,signer_id:a.signer_id,checkpoint:canonicalCheckpoint(a.checkpoint),policy_sha256:a.policy_sha256,floor:canonicalFloor(a.floor),challenge:a.challenge,issued_at_ms:a.issued_at_ms,expires_at_ms:a.expires_at_ms,payload_sha256:a.payload_sha256,payload_bytes:a.payload_bytes,signature_base64url:''};}
export function recoverySigningBytes(a){return Buffer.from('turing.recovery-attestation.v1\0'+JSON.stringify(body(a)));}
function checkState(s,c,p){if(!same(checkpointFromSnapshot(s),c))throw Error('recovery snapshot commitment mismatch');const row=s.tables.state[0];if(row.id!==1||row.policy!==membershipDigest(p)||!same(canonicalFloor(JSON.parse(row.floor)),p.floor))throw Error('recovery authority pin mismatch');}
// The trusted signer reads committed state, never signs caller-provided snapshot bytes.
export function exportSignedRecovery(witness,{pin,privateKey,policy,challenge,now}){
  const p=validatePolicy(policy);pinKey(pin,p);
  if(!hex(challenge)||!uint(now)||!uint(now+TTL))throw Error('invalid recovery challenge or clock');
  if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519'||createPublicKey(privateKey).export({format:'jwk'}).x!==pin.public_key_base64url)throw Error('recovery signing key mismatch');
  const {checkpoint,snapshot}=witness.readSnapshot();checkState(snapshot,checkpoint,p);
  if(checkpoint.store_id!==witness.storeId||snapshot.tables.state[0].last_ms>now)throw Error('recovery witness identity or clock mismatch');
  const payload=Buffer.from(JSON.stringify(snapshot));if(payload.length>MAX)throw Error('recovery payload exceeds limit');
  const attestation={schema:'turing.recovery-attestation.v1',signer_id:pin.signer_id,checkpoint,policy_sha256:membershipDigest(p),floor:p.floor,challenge,issued_at_ms:now,expires_at_ms:now+TTL,payload_sha256:hash(payload),payload_bytes:payload.length,signature_base64url:''};
  attestation.signature_base64url=sign(null,recoverySigningBytes(attestation),privateKey).toString('base64url');return {attestation,payload};
}
// Inputs pin, expectedCheckpoint, challenge, time and policy must be provisioned
// by the recovering host independently of the transfer. Return detached state.
export function verifySignedRecovery(bundle,{pin,expectedCheckpoint,policy,challenge,now}){
  exact(bundle,['attestation','payload']);const p=validatePolicy(policy),key=pinKey(pin,p),expected=canonicalCheckpoint(expectedCheckpoint),a=body(bundle.attestation),bytes=bundle.payload;
  if(!Buffer.isBuffer(bytes)||bytes.length>MAX||bytes.length!==a.payload_bytes||!uint(a.payload_bytes))throw Error('recovery payload length mismatch');
  if(a.schema!=='turing.recovery-attestation.v1'||a.signer_id!==pin.signer_id||!same(a.checkpoint,expected)||a.policy_sha256!==membershipDigest(p)||!same(a.floor,p.floor)||!hex(challenge)||a.challenge!==challenge||!uint(now)||!uint(a.issued_at_ms)||!uint(a.expires_at_ms)||a.issued_at_ms>now||now>=a.expires_at_ms||a.expires_at_ms-a.issued_at_ms!==TTL||!hex(a.payload_sha256))throw Error('recovery attestation pin or lease mismatch');
  if(!verify(null,recoverySigningBytes(bundle.attestation),key,decode(bundle.attestation.signature_base64url,64)))throw Error('invalid recovery signature');
  if(hash(bytes)!==a.payload_sha256)throw Error('recovery payload digest mismatch');
  const snapshot=JSON.parse(bytes.toString('utf8'));if(!Buffer.from(JSON.stringify(snapshot)).equals(bytes))throw Error('noncanonical recovery payload');
  checkState(snapshot,expected,p);if(snapshot.tables.state[0].last_ms>a.issued_at_ms)throw Error('recovery snapshot clock mismatch');
  return {checkpoint:expected,snapshot};
}
// Offline reconstruction uses a read-only verified transfer; it is not a live
// CAS witness. Normal gate open must subsequently check the actual witness.
export function restoreSignedExecutor(path,bundle,trust){
  const {checkpoint,snapshot}=verifySignedRecovery(bundle,trust);
  const view={storeId:checkpoint.store_id,read:()=>checkpoint,readSnapshot:()=>({checkpoint,snapshot})};
  return restoreExecutor(path,view,{expectedCheckpoint:checkpoint,policy:trust.policy});
}
