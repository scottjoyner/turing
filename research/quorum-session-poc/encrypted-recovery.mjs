// Q9 experimental recipient-bound encryption; not an RFC 9180 HPKE implementation.
import {createHash,createPublicKey,generateKeyPairSync,diffieHellman,hkdfSync,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {exportSignedRecovery,verifySignedRecovery} from './signed-recovery.mjs';
import {restoreExecutor} from './recovery.mjs';
const MAX=34*1024*1024;
const exact=(v,fields)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==fields.length||fields.some(k=>!Object.hasOwn(v,k)))throw Error('invalid encrypted recovery fields');};
const hash=x=>createHash('sha256').update(x).digest();
function decode(v,n){if(typeof v!=='string'||v.length!==Math.ceil(n*8/6)||!(/^[A-Za-z0-9_-]+$/).test(v))throw Error('invalid encrypted recovery encoding');const b=Buffer.from(v,'base64url');if(b.length!==n||b.toString('base64url')!==v)throw Error('noncanonical encrypted recovery encoding');return b;}
function publicKey(x){return createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b656e032100','hex'),decode(x,32)]),format:'der',type:'spki'});}
function recipientPin(p){exact(p,['recipient_id','public_key_base64url']);if(typeof p.recipient_id!=='string'||!(/^[a-z0-9][a-z0-9._:-]{0,127}$/).test(p.recipient_id))throw Error('invalid recovery recipient');publicKey(p.public_key_base64url);return p;}
function headerBytes(h){exact(h,['schema','recipient_id','recipient_key','ephemeral_key','nonce','challenge']);if(h.schema!=='turing.encrypted-recovery.v1'||typeof h.challenge!=='string'||!(/^[a-f0-9]{64}$/).test(h.challenge))throw Error('invalid encrypted recovery header');recipientPin({recipient_id:h.recipient_id,public_key_base64url:h.recipient_key});publicKey(h.ephemeral_key);decode(h.nonce,12);return Buffer.from('turing.encrypted-recovery.v1\0'+JSON.stringify({schema:h.schema,recipient_id:h.recipient_id,recipient_key:h.recipient_key,ephemeral_key:h.ephemeral_key,nonce:h.nonce,challenge:h.challenge}));}
function derive(privateKey,peer,aad){const secret=diffieHellman({privateKey,publicKey:publicKey(peer)});try{if(secret.every(b=>b===0))throw Error('invalid X25519 shared secret');return Buffer.from(hkdfSync('sha256',secret,hash(aad),Buffer.from('turing.encrypted-recovery.key.v1'),32));}finally{secret.fill(0);}}
const boundChallenge=aad=>hash(Buffer.concat([Buffer.from('turing.encrypted-recovery.challenge.v1\0'),aad])).toString('hex');
// Recipient pin and challenge are independently provisioned by the host.
export function exportEncryptedRecovery(witness,{recipient,challenge,...options}){
  const p=recipientPin(recipient),ephemeral=generateKeyPairSync('x25519');
  const header={schema:'turing.encrypted-recovery.v1',recipient_id:p.recipient_id,recipient_key:p.public_key_base64url,ephemeral_key:ephemeral.publicKey.export({format:'jwk'}).x,nonce:randomBytes(12).toString('base64url'),challenge};
  const aad=headerBytes(header),key=derive(ephemeral.privateKey,p.public_key_base64url,aad);
  try{const {attestation,payload}=exportSignedRecovery(witness,{...options,challenge:boundChallenge(aad)});try{const c=createCipheriv('aes-256-gcm',key,decode(header.nonce,12));c.setAAD(aad);const ciphertext=Buffer.concat([c.update(payload),c.final()]);return {header,attestation,ciphertext,tag:c.getAuthTag().toString('base64url')};}finally{payload.fill(0);}}finally{key.fill(0);}
}
export function verifyEncryptedRecovery(bundle,{recipient,recipientPrivateKey,challenge,...trust}){
  exact(bundle,['header','attestation','ciphertext','tag']);const p=recipientPin(recipient),h=bundle.header,aad=headerBytes(h);
  if(h.recipient_id!==p.recipient_id||h.recipient_key!==p.public_key_base64url||h.challenge!==challenge)throw Error('encrypted recovery recipient or challenge mismatch');
  if(recipientPrivateKey?.type!=='private'||recipientPrivateKey.asymmetricKeyType!=='x25519'||createPublicKey(recipientPrivateKey).export({format:'jwk'}).x!==p.public_key_base64url)throw Error('recovery recipient key mismatch');
  if(!Buffer.isBuffer(bundle.ciphertext)||bundle.ciphertext.length>MAX||bundle.ciphertext.length!==bundle.attestation?.payload_bytes)throw Error('encrypted recovery payload length mismatch');
  const tag=decode(bundle.tag,16),key=derive(recipientPrivateKey,h.ephemeral_key,aad);let partial,tail,payload;
  try{const d=createDecipheriv('aes-256-gcm',key,decode(h.nonce,12));d.setAAD(aad);d.setAuthTag(tag);partial=d.update(bundle.ciphertext);tail=d.final();payload=Buffer.concat([partial,tail]);return verifySignedRecovery({attestation:bundle.attestation,payload},{...trust,challenge:boundChallenge(aad)});}finally{partial?.fill(0);tail?.fill(0);payload?.fill(0);key.fill(0);}
}
export function restoreEncryptedExecutor(path,bundle,trust){const {checkpoint,snapshot}=verifyEncryptedRecovery(bundle,trust);const view={storeId:checkpoint.store_id,read:()=>checkpoint,readSnapshot:()=>({checkpoint,snapshot})};return restoreExecutor(path,view,{expectedCheckpoint:checkpoint,policy:trust.policy});}
