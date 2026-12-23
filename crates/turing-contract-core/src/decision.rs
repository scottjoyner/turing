//! Portable verification decision. Persistence is deliberately delegated to a host.
use crate::{auth::{self,SignedContract,TrustRoot},canonical::Contract};
/// Host must provide independently authenticated trust roots and durable monotonic generation.
pub fn decide(signed:&SignedContract<'_>,roots:&[TrustRoot<'_>],high_water:u64)->Result<[u8;32],auth::AuthError>{
 auth::verify(signed,roots,high_water)
}
#[cfg(test)]
mod tests {
 use super::*;use crate::canonical::encode;
 use ed25519_dalek::{Signer,SigningKey};
 #[test]fn portable_signed_decision(){
  let key=SigningKey::from_bytes(&[11u8;32]); // TEST ONLY
  let c=Contract{schema:1,component:"renderer",issuer:"test",audience:"world",generation:7,graph_namespace:"world",graph_revision:1,capabilities:&["graph.read"]};
  let sig=key.sign(&encode(&c).unwrap()).to_bytes();
  let roots=[TrustRoot{issuer:"test",public_key:key.verifying_key().to_bytes(),revoked:false}];
  let signed=SignedContract{contract:c,signature:sig};
  assert!(decide(&signed,&roots,6).is_ok());
  assert_eq!(decide(&signed,&roots,7),Err(auth::AuthError::Replay));
  assert_eq!(decide(&signed,&[],6),Err(auth::AuthError::UnknownIssuer));
 }
}
