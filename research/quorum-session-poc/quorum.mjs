// Standalone reference for the Turing witness v1 wire profile; not a deployed service.
import { createHash, createPublicKey, verify } from 'node:crypto';
const fail = message => { throw new Error(message); };
const exact = (v, names) => { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== names.length || names.some(k => !Object.hasOwn(v,k))) fail('invalid fields'); };
const order = (v, names) => { exact(v,names); return Object.fromEntries(names.map(k=>[k,v[k]])); };
const hex = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const uint = v => Number.isSafeInteger(v) && v >= 0;
const id = v => typeof v === 'string' && /^[a-z0-9][a-z0-9._:-]{0,127}$/.test(v);
const b64 = (v,n) => { if(typeof v !== 'string' || v.length !== Math.ceil(n*8/6) || !/^[A-Za-z0-9_-]+$/.test(v)) fail('invalid base64url'); const b=Buffer.from(v,'base64url'); if(b.length!==n||b.toString('base64url')!==v) fail('noncanonical base64url'); return b; };
const digest=(domain,v)=>createHash('sha256').update(domain+'\0').update(JSON.stringify(v)).digest('hex');
export function canonicalRoot(root) { const r=order(root,['authority_id','public_key_base64url','network_id','tenant_id','namespace_id','registry_id','contract_id']); b64(r.public_key_base64url,32); for(const k of ['authority_id','network_id','tenant_id','namespace_id','registry_id','contract_id']) if(!id(r[k])) fail('invalid root identity'); return r; }
export function canonicalFloor(floor) { const f=order(floor,['generation','receipt_sha256','contract_ref']); f.contract_ref=order(f.contract_ref,['registry_id','contract_id','version','digest_sha256']); if(!uint(f.generation)||!f.generation||!hex(f.receipt_sha256)||!uint(f.contract_ref.version)||!f.contract_ref.version||!hex(f.contract_ref.digest_sha256)||!id(f.contract_ref.registry_id)||!id(f.contract_ref.contract_id)) fail('invalid floor'); return f; }
export function rootDigest(root){return digest('turing.authority-root.v1',canonicalRoot(root));}
export function anchorBytes(anchor){const a=order(anchor,['schema','witness_id','root_sha256','floor','challenge','issued_at_ms','expires_at_ms','signature_base64url']); a.floor=canonicalFloor(a.floor); a.signature_base64url=''; return Buffer.from('turing.authority-witness.v1\0'+JSON.stringify(a));}
// Strict fixed policy: trusted membership is independent of responses. No threshold changes from input anchors.
export function validatePolicy({root,floor,pins,threshold}) {
  const r=canonicalRoot(root), f=canonicalFloor(floor);
  if(f.contract_ref.registry_id!==r.registry_id||f.contract_ref.contract_id!==r.contract_id) fail('floor scope mismatch');
  if(!Array.isArray(pins)||pins.length<3||pins.length>16||!uint(threshold)||threshold<=pins.length/2||threshold>pins.length) fail('invalid majority policy');
  const members=new Map(), keys=new Set([r.public_key_base64url]);
  for(const p of pins){exact(p,['witness_id','public_key_base64url']);b64(p.public_key_base64url,32);if(!id(p.witness_id)||members.has(p.witness_id)||keys.has(p.public_key_base64url))fail('duplicate identity/key or authority key reuse'); keys.add(p.public_key_base64url);members.set(p.witness_id,p.public_key_base64url);}
  return {root:r,floor:f,pins:[...members].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([witness_id,public_key_base64url])=>({witness_id,public_key_base64url})),threshold};
}
export function verifyQuorum({root,floor,pins,threshold,anchors,challenge,now}) {
  const policy=validatePolicy({root,floor,pins,threshold}), r=policy.root, f=policy.floor;
  if(!Array.isArray(anchors)||anchors.length>policy.pins.length||!hex(challenge)||!uint(now)) fail('invalid quorum input');
  const members=new Map(policy.pins.map(p=>[p.witness_id,p.public_key_base64url]));
  const seen=new Set(); const accepted=[]; const expected=JSON.stringify(f), rootHash=rootDigest(r);
  for(const a of anchors){const bytes=anchorBytes(a); if(bytes.length>8192)fail('anchor too large'); if(!members.has(a.witness_id)||seen.has(a.witness_id)) fail('unknown or duplicate witness');seen.add(a.witness_id);
    if(a.schema!=='turing.authority-witness.v1'||a.root_sha256!==rootHash||a.challenge!==challenge||JSON.stringify(canonicalFloor(a.floor))!==expected||!uint(a.issued_at_ms)||!uint(a.expires_at_ms)||a.issued_at_ms>now||now>=a.expires_at_ms||a.expires_at_ms-a.issued_at_ms>60000) fail('anchor commitment or lease mismatch');
    const pk=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),b64(members.get(a.witness_id),32)]),format:'der',type:'spki'});
    if(!verify(null,bytes,pk,b64(a.signature_base64url,64)))fail('invalid witness signature'); accepted.push(a.witness_id);
  }
  if(accepted.length<threshold)fail('insufficient quorum');
  return {status:'QUORUM_MATCH',threshold,member_count:pins.length,accepted:accepted.sort(),floor:f};
}
