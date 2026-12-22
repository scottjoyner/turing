//! POC 002F: local admission orchestration; not multi-process atomic or distributed consensus.
use std::{io,path::Path};
use crate::{auth::{self,SignedContract,TrustRoot},generation_store};
#[derive(Debug)]
pub enum AdmissionError { Store(io::Error), Authentication(auth::AuthError) }
/// Caller must ensure exclusive access to state and immutable trusted root provisioning.
/// Never advance generation until signature verification succeeds.
pub fn admit_local(
 signed:&SignedContract<'_>, roots:&[TrustRoot<'_>], state:&Path
)->Result<[u8;32],AdmissionError>{
 let prior=generation_store::read_generation(state).map_err(AdmissionError::Store)?;
 let digest=auth::verify(signed,roots,prior).map_err(AdmissionError::Authentication)?;
 generation_store::advance(state,prior,signed.contract.generation).map_err(AdmissionError::Store)?;
 Ok(digest)
}
#[cfg(test)]
mod tests{
 use super::*;
 use crate::canonical::{Contract,encode};
 use ed25519_dalek::{Signer,SigningKey};
 use std::fs;
 #[test]fn signed_restart_replay_and_tamper(){
  let dir=std::env::temp_dir().join(format!("turing-admit-{}",std::process::id()));
  fs::create_dir_all(&dir).unwrap();let path=dir.join("generation");
  let _=fs::remove_file(&path);let _=fs::remove_file(path.with_extension("generation.tmp"));
  let key=SigningKey::from_bytes(&[9u8;32]); // Test-only key.
  let roots=[TrustRoot{issuer:"node-test",public_key:key.verifying_key().to_bytes(),revoked:false}];
  let make=|generation|Contract{schema:1,component:"renderer",issuer:"node-test",audience:"world-a",generation,graph_namespace:"world-a",graph_revision:2,capabilities:&["graph.read"]};
  let c=make(4);let sig=key.sign(&encode(&c).unwrap()).to_bytes();
  let signed=SignedContract{contract:c,signature:sig};
  assert!(admit_local(&signed,&roots,&path).is_ok());
  assert_eq!(generation_store::read_generation(&path).unwrap(),4);
  assert!(matches!(admit_local(&signed,&roots,&path),Err(AdmissionError::Authentication(auth::AuthError::Replay))));
  let c5=make(5);let mut sig5=key.sign(&encode(&c5).unwrap()).to_bytes();sig5[0]^=1;
  let bad=SignedContract{contract:c5,signature:sig5};
  assert!(matches!(admit_local(&bad,&roots,&path),Err(AdmissionError::Authentication(auth::AuthError::InvalidSignature))));
  assert_eq!(generation_store::read_generation(&path).unwrap(),4);
  let c5=make(5);let good=SignedContract{signature:key.sign(&encode(&c5).unwrap()).to_bytes(),contract:c5};
  assert!(admit_local(&good,&roots,&path).is_ok());
  assert_eq!(generation_store::read_generation(&path).unwrap(),5);
  fs::remove_dir_all(dir).unwrap();
 }
}
