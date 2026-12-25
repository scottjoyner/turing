// Bounded binary framing for the experimental Q9 encrypted recovery envelope.
// Host owns transport authentication, deadlines, cancellation and trust pins.
import {parseWire} from './wire.mjs';
import {restoreEncryptedExecutor} from './encrypted-recovery.mjs';
const MAGIC=Buffer.from('TQR1');
export const FRAME_LIMITS=Object.freeze({prefix:12,metadata:16384,ciphertext:34*1024*1024,chunks:65536});
const exact=(v,k)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==k.length||k.some(x=>!Object.hasOwn(v,x)))throw Error('invalid frame metadata fields');};
function limit(n){if(!Number.isSafeInteger(n)||n<1||n>FRAME_LIMITS.ciphertext)throw Error('invalid trusted ciphertext limit');return n;}
function metadata(bytes,length){
  const m=parseWire(bytes);
  exact(m,['header','attestation','tag']);
  exact(m.header,['schema','recipient_id','recipient_key','ephemeral_key','nonce','challenge']);
  exact(m.attestation,['schema','signer_id','checkpoint','policy_sha256','floor','challenge','issued_at_ms','expires_at_ms','payload_sha256','payload_bytes','signature_base64url']);
  if(m.header.schema!=='turing.encrypted-recovery.v1'||m.attestation.schema!=='turing.recovery-attestation.v1'||m.attestation.payload_bytes!==length||typeof m.tag!=='string'||!(/^[A-Za-z0-9_-]{22}$/).test(m.tag)||Buffer.from(m.tag,'base64url').toString('base64url')!==m.tag)throw Error('invalid frame metadata or payload length');
  return m;
}
export function encodeRecoveryFrame(bundle,{maxCiphertext=FRAME_LIMITS.ciphertext}={}){
  const max=limit(maxCiphertext);
  exact(bundle,['header','attestation','ciphertext','tag']);
  const c=bundle.ciphertext;
  if(!Buffer.isBuffer(c)||c.length<1||c.length>max)throw Error('frame ciphertext limit');
  const m=Buffer.from(JSON.stringify({header:bundle.header,attestation:bundle.attestation,tag:bundle.tag}));
  if(m.length<1||m.length>FRAME_LIMITS.metadata)throw Error('frame metadata limit');
  metadata(m,c.length);
  const p=Buffer.alloc(FRAME_LIMITS.prefix);MAGIC.copy(p);p.writeUInt32BE(m.length,4);p.writeUInt32BE(c.length,8);
  return Buffer.concat([p,m,c]);
}
// Exactly one frame per finite byte stream. Metadata is validated before allocating
// ciphertext. The source must itself cap upstream chunk allocation and idle time.
export async function decodeRecoveryFrame(chunks,{maxCiphertext=FRAME_LIMITS.ciphertext}={}){
  const max=limit(maxCiphertext),p=Buffer.alloc(FRAME_LIMITS.prefix);
  let used=0,stage=0,m,c,parsed,ctLength,count=0;
  for await(const input of chunks){
    if(!(input instanceof Uint8Array)||!input.byteLength||++count>FRAME_LIMITS.chunks)throw Error('invalid frame chunk or chunk limit');
    if(input.byteLength>FRAME_LIMITS.prefix+FRAME_LIMITS.metadata+max)throw Error('frame chunk exceeds limit');
    const b=Buffer.from(input.buffer,input.byteOffset,input.byteLength);let off=0;
    while(off<b.length){
      if(stage===3)throw Error('trailing frame data');
      const target=stage===0?p:stage===1?m:c;
      const n=Math.min(target.length-used,b.length-off);b.copy(target,used,off,off+n);off+=n;used+=n;
      if(used!==target.length)continue;
      used=0;
      if(stage===0){
        if(!p.subarray(0,4).equals(MAGIC))throw Error('invalid recovery frame magic');
        const ml=p.readUInt32BE(4);ctLength=p.readUInt32BE(8);
        if(ml<1||ml>FRAME_LIMITS.metadata||ctLength<1||ctLength>max)throw Error('recovery frame length limit');
        m=Buffer.alloc(ml);stage=1;
      }else if(stage===1){parsed=metadata(m,ctLength);c=Buffer.alloc(ctLength);stage=2;}
      else stage=3;
    }
  }
  if(stage!==3)throw Error('truncated recovery frame');
  return {header:parsed.header,attestation:parsed.attestation,ciphertext:c,tag:parsed.tag};
}
export async function restoreFramedExecutor(path,chunks,trust,{clock=Date.now,maxCiphertext=FRAME_LIMITS.ciphertext}={}){
  if(typeof clock!=='function')throw Error('invalid trusted recovery clock');
  const bundle=await decodeRecoveryFrame(chunks,{maxCiphertext});
  // Evaluate lease at admission, not when the caller starts downloading.
  const now=clock();
  if(!Number.isSafeInteger(now)||now<0)throw Error('invalid trusted recovery clock');
  return restoreEncryptedExecutor(path,bundle,{...trust,now});
}
