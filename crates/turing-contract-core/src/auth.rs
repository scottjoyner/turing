//! POC 002D: cryptographic verification, not a complete admission system.
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use sha2::{Digest, Sha256};
use crate::canonical::{encode, Contract};
#[derive(Debug, PartialEq, Eq)]
pub enum AuthError { Encoding, UnknownIssuer, InvalidKey, InvalidSignature, Revoked, Replay }
pub struct TrustRoot<'a> { pub issuer: &'a str, pub public_key: [u8; 32], pub revoked: bool }
pub struct SignedContract<'a> { pub contract: Contract<'a>, pub signature: [u8; 64] }
/// Domain-separated SHA-256 commitment of canonical contract bytes.
pub fn commitment(contract: &Contract<'_>) -> Result<[u8; 32], AuthError> {
 let bytes=encode(contract).map_err(|_|AuthError::Encoding)?;
 let mut hash=Sha256::new();
 hash.update(b"TURING-COMMITMENT\0V1\0");
 hash.update(&bytes);
 Ok(hash.finalize().into())
}
/// Caller must supply trusted roots and a durable high-water generation.
pub fn verify(signed: &SignedContract<'_>, roots: &[TrustRoot<'_>], high_water: u64) -> Result<[u8; 32], AuthError> {
 if signed.contract.generation <= high_water { return Err(AuthError::Replay); }
 let root=roots.iter().find(|r|r.issuer==signed.contract.issuer).ok_or(AuthError::UnknownIssuer)?;
 if root.revoked {return Err(AuthError::Revoked);}
 let key=VerifyingKey::from_bytes(&root.public_key).map_err(|_|AuthError::InvalidKey)?;
 let bytes=encode(&signed.contract).map_err(|_|AuthError::Encoding)?;
 let sig=Signature::from_bytes(&signed.signature);
 key.verify(&bytes,&sig).map_err(|_|AuthError::InvalidSignature)?;
 commitment(&signed.contract)
}
#[cfg(test)]
mod tests {
 use super::*;
 use ed25519_dalek::{Signer,SigningKey};
 fn fixture()->Contract<'static>{Contract{schema:1,component:"renderer",issuer:"test-issuer",audience:"world-a",generation:4,graph_namespace:"world-a",graph_revision:2,capabilities:&["graph.read"]}}
 #[test] fn valid_and_negative_controls() {
  // Deterministic TEST-ONLY key. Never use for deployment.
  let sk=SigningKey::from_bytes(&[7u8;32]);
  let roots=[TrustRoot{issuer:"test-issuer",public_key:sk.verifying_key().to_bytes(),revoked:false}];
  let c=fixture();
  let sig=sk.sign(&encode(&c).unwrap()).to_bytes();
  let signed=SignedContract{contract:c,signature:sig};
  assert!(verify(&signed,&roots,3).is_ok());
  assert_eq!(verify(&signed,&[],3),Err(AuthError::UnknownIssuer));
  assert_eq!(verify(&signed,&roots,4),Err(AuthError::Replay));
  let revoked=[TrustRoot{issuer:"test-issuer",public_key:sk.verifying_key().to_bytes(),revoked:true}];
  assert_eq!(verify(&signed,&revoked,3),Err(AuthError::Revoked));
  let mut tampered=signed.signature;tampered[0]^=1;
  let bad=SignedContract{contract:fixture(),signature:tampered};
  assert_eq!(verify(&bad,&roots,3),Err(AuthError::InvalidSignature));
  let mut modified=fixture();modified.audience="world-b";
  let bad=SignedContract{contract:modified,signature:sig};
  assert_eq!(verify(&bad,&roots,3),Err(AuthError::InvalidSignature));
 }
 #[test] fn commitment_changes_with_generation() {
  let mut b=fixture();b.generation+=1;
  assert_ne!(commitment(&fixture()).unwrap(),commitment(&b).unwrap());
 }
}
