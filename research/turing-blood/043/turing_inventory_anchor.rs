//! Signed research head commitments. A valid receipt is not an execution grant.
use crate::turing_review_inventory::{Evidence,Inventory};
use ring::signature::{UnparsedPublicKey,ED25519};
use serde::{Serialize,Deserialize};
use sha2::{Sha256,Digest};
use std::{fs::File,io::Read,path::Path};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
pub fn sha(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
pub fn hex(b:&[u8])->String{b.iter().map(|x|format!("{x:02x}")).collect()}
pub fn unhex(s:&str,n:usize)->R<Vec<u8>>{need(s.len()==n*2&&s.bytes().all(|x|x.is_ascii_digit()||(b'a'..=b'f').contains(&x)),"hex")?;(0..n).map(|i|u8::from_str_radix(&s[2*i..2*i+2],16).map_err(err)).collect()}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Body{pub schema:String,pub evidence_genesis:String,pub revision:u64,pub head:String,pub ledger_sha256:String,pub previous_anchor:String,pub issued:u64,pub execution_authorized:bool,pub capacity_reserved:bool,pub admission:String}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Anchor{pub body:Body,pub signature:String}
pub fn message(b:&Body)->R<Vec<u8>>{let mut v=b"turing/inventory-anchor/v1\0".to_vec();v.extend(serde_json::to_vec(b).map_err(err)?);Ok(v)}
pub fn identity(a:&Anchor)->R<String>{let mut v=b"turing/inventory-anchor-id/v1\0".to_vec();v.extend(serde_json::to_vec(a).map_err(err)?);Ok(sha(&v))}
pub fn read_bound(path:&Path,max:u64)->R<Vec<u8>>{let mut b=vec![];File::open(path).map_err(err)?.take(max+1).read_to_end(&mut b).map_err(err)?;need(b.len()as u64<=max,"file bound")?;Ok(b)}
#[derive(Debug,Serialize)]
pub struct Review{pub revision:u64,pub head:String,pub anchor:String,pub verified_anchors:usize,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool,pub admission:String}
pub fn verify(e:&Evidence,ledger:&Path,chain:&[Anchor],pubkey:&[u8],key_pin:&str,external_anchor:&str,now:u64)->R<Review>{
 need(pubkey.len()==32&&sha(pubkey)==key_pin,"key pin")?;
 need(!chain.is_empty()&&chain.len()<=97,"anchor inventory")?;
 let last=chain.last().ok_or("empty")?;
 need(identity(last)?==external_anchor,"external anchor mismatch")?;
 let inv=Inventory::open(ledger,e,&last.body.head,false)?;
 let b=read_bound(ledger,262144)?;
 let mut offsets=vec![0];for(i,x)in b.iter().enumerate(){if *x==b'\n'{offsets.push(i+1)}}
 need(offsets.last()==Some(&b.len())&&offsets.len()as u64==inv.snapshot().revision+1,"ledger count")?;
 let genesis=e.genesis()?;let mut previous="0".repeat(64);let mut rev=None;let mut time=0;
 for a in chain{
  let v=&a.body;
  need(v.schema=="turing.inventory-anchor.v1"&&v.evidence_genesis==genesis&&v.previous_anchor==previous&&!v.execution_authorized&&!v.capacity_reserved&&v.admission=="HOLD","anchor context")?;
  need(rev.map_or(v.revision==0,|r|v.revision>r)&&v.revision<=inv.snapshot().revision&&v.issued>=time&&v.issued<=now&&v.issued>0,"anchor sequence")?;
  let end=offsets[v.revision as usize];let expected_head=if v.revision==0{genesis.clone()}else{
   let start=offsets[v.revision as usize-1];let x:serde_json::Value=serde_json::from_slice(&b[start..end]).map_err(err)?;x["head"].as_str().ok_or("frame head")?.to_owned()};
  need(v.head==expected_head&&v.ledger_sha256==sha(&b[..end]),"ledger commitment")?;
  UnparsedPublicKey::new(&ED25519,pubkey).verify(&message(v)?,&unhex(&a.signature,64)?).map_err(|_|"signature".to_owned())?;
  previous=identity(a)?;rev=Some(v.revision);time=v.issued;
 }
 need(last.body.revision==inv.snapshot().revision&&now-time<=300,"final revision or stale anchor")?;
 Ok(Review{revision:last.body.revision,head:last.body.head.clone(),anchor:previous,verified_anchors:chain.len(),execution_authorized:false,capacity_reserved:false,source_authenticated:false,admission:"HOLD".into()})
}
