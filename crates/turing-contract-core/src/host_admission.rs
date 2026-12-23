//! POC 002H: host-controlled generation state interface.
//! A host implementation must serialize competing writers and provide durable anti-rollback.
use crate::{auth::{self,SignedContract,TrustRoot},decision};
#[derive(Debug,PartialEq,Eq)]
pub enum Error { Authentication(auth::AuthError), StateUnavailable, Conflict }
/// Implementations must make compare_and_advance atomic and durable, and fail closed.
/// This trait itself does not enforce those properties.
pub trait GenerationHost {
 fn high_water(&self,issuer:&str,component:&str)->Result<u64,Error>;
 fn compare_and_advance(&mut self,issuer:&str,component:&str,expected:u64,next:u64)->Result<(),Error>;
}
pub fn admit<H:GenerationHost>(host:&mut H,signed:&SignedContract<'_>,roots:&[TrustRoot<'_>])->Result<[u8;32],Error>{
 let c=&signed.contract;
 let prior=host.high_water(c.issuer,c.component).map_err(|_|Error::StateUnavailable)?;
 let digest=decision::decide(signed,roots,prior).map_err(Error::Authentication)?;
 host.compare_and_advance(c.issuer,c.component,prior,c.generation)?;
 Ok(digest)
}
#[cfg(test)]
mod tests {
 use super::*;use crate::canonical::{Contract,encode};use ed25519_dalek::{Signer,SigningKey};
 struct Mock { generation:u64, conflict:bool, unavailable:bool }
 impl GenerationHost for Mock {
  fn high_water(&self,_:&str,_:&str)->Result<u64,Error>{
   if self.unavailable{Err(Error::StateUnavailable)}else{Ok(self.generation)}
  }
  fn compare_and_advance(&mut self,_:&str,_:&str,expected:u64,next:u64)->Result<(),Error>{
   if self.conflict || self.generation!=expected{return Err(Error::Conflict)}
   self.generation=next;Ok(())
  }
 }
 #[test]fn admission_host_contract(){
  let key=SigningKey::from_bytes(&[13u8;32]); // test only
  let c=Contract{schema:1,component:"renderer",issuer:"node-a",audience:"world-a",generation:5,graph_namespace:"world-a",graph_revision:2,capabilities:&["graph.read"]};
  let signed=SignedContract{signature:key.sign(&encode(&c).unwrap()).to_bytes(),contract:c};
  let roots=[TrustRoot{issuer:"node-a",public_key:key.verifying_key().to_bytes(),revoked:false}];
  let mut host=Mock{generation:4,conflict:false,unavailable:false};
  assert!(admit(&mut host,&signed,&roots).is_ok());assert_eq!(host.generation,5);
  assert_eq!(admit(&mut host,&signed,&roots),Err(Error::Authentication(auth::AuthError::Replay)));
  host.generation=4;host.conflict=true;
  assert_eq!(admit(&mut host,&signed,&roots),Err(Error::Conflict));assert_eq!(host.generation,4);
  host.conflict=false;host.unavailable=true;
  assert_eq!(admit(&mut host,&signed,&roots),Err(Error::StateUnavailable));
 }
}
