import test from 'node:test';
import assert from 'node:assert/strict';
import {ContractRegistry} from './contract-registry.js';
const digest = 'a'.repeat(64);
const ref = {id:'demo',version:1,digest,signer:'a'};
test('registry pins version, digest and signer',()=>{
 const r=new ContractRegistry(); r.publish({...ref,signers:['a']});
 assert.equal(r.resolve(ref),'POLICY_MATCH_UNAUTHENTICATED');
 for(const patch of [{version:2},{digest:'b'.repeat(64)},{signer:'b'},{id:'other'}])
  assert.equal(r.resolve({...ref,...patch}),'DENY');
});
test('revocation through version advance and unavailable authority',()=>{
 const r=new ContractRegistry(); r.publish({...ref,signers:['a']});
 assert.throws(()=>r.publish({...ref,signers:['b']}));
 r.publish({...ref,version:2,signers:['b']});
 assert.equal(r.resolve(ref),'DENY');
 assert.equal(r.resolve({...ref,version:2}),'DENY');
 r.setAvailable(false); assert.equal(r.resolve(ref),'INDETERMINATE');
});
