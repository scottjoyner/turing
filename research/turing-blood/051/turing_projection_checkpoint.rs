//! Signed common-projection research checkpoints; no operational authority.
use crate::{turing_common_projection as p,turing_review_inventory::{Evidence,Event,Inventory},turing_inventory_anchor as a};
use ring::signature::{UnparsedPublicKey,ED25519};use serde::{Serialize,Deserialize};use serde_json::Value;use std::path::Path;
type R<T>=Result<T,String>;
fn need(v:bool,m:&str)->R<()>{if v{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(x:&T)->R<Vec<u8>>{serde_json::to_vec(x).map_err(|e|e.to_string())}
fn domain<T:Serialize>(d:&[u8],x:&T)->R<Vec<u8>>{let mut b=d.to_vec();b.extend(raw(x)?);Ok(b)}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub struct Body{pub schema:String,pub genesis:String,pub revision:u64,pub journal_head:String,pub ledger_prefix:String,pub projection:String,pub storage:String,pub previous:String,pub issued:u64,pub admission:String,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub struct Signed{pub body:Body,pub signature:String}
pub fn message(b:&Body)->R<Vec<u8>>{domain(b"turing/common-checkpoint/v1\0",b)}
pub fn identity(s:&Signed)->R<String>{Ok(a::sha(&domain(b"turing/common-checkpoint-id/v1\0",s)?))}
pub fn body(s:&p::Stored,prefix:&[u8],previous:String,issued:u64)->R<Body>{Ok(Body{schema:"turing.common-checkpoint.v1".into(),genesis:s.projection.genesis.clone(),revision:s.projection.revision,journal_head:s.journal_head.clone(),ledger_prefix:a::sha(prefix),projection:p::identity(&s.projection)?,storage:p::storage_identity(s)?,previous,issued,admission:"HOLD".into(),execution_authorized:false,capacity_reserved:false,source_authenticated:false})}
#[derive(Debug,Serialize,PartialEq,Eq)]pub struct Review{pub revision:u64,pub checkpoints:usize,pub journal_head:String,pub projection:String,pub storage:String,pub anchor:String,pub admission:&'static str,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool,pub independent_operational_custody:bool}
pub fn verify(e:&Evidence,ledger:&Path,snapshot:&Path,chain:&[Signed],public:&[u8],key_pin:&str,anchor_pin:&str,storage_pin:&str,now:u64)->R<Review>{
 need(public.len()==32&&a::sha(public)==key_pin&&!chain.is_empty()&&chain.len()<=97,"key or chain")?;let last=chain.last().ok_or("chain")?;need(identity(last)?==anchor_pin&&last.body.storage==storage_pin,"external pins")?;
 let journal=Inventory::open(ledger,e,&last.body.journal_head,false)?;let data=a::read_bound(ledger,262144)?;need(data.is_empty()||data.ends_with(b"\n"),"ledger tail")?;
 let mut state=p::empty(e)?;let mut previous="0".repeat(64);let mut offset=0;let mut index=0;let mut issued=0;let mut revision=None;
 let mut check=|s:&p::Stored,end:usize|->R<()>{if let Some(x)=chain.get(index){if x.body.revision==s.projection.revision{need(revision.map_or(s.projection.revision==0,|r|s.projection.revision>r)&&x.body.issued>=issued&&x.body.issued>0&&x.body.issued<=now,"checkpoint order")?;need(x.body==body(s,&data[..end],previous.clone(),x.body.issued)?,"checkpoint state")?;UnparsedPublicKey::new(&ED25519,public).verify(&message(&x.body)?,&a::unhex(&x.signature,64)?).map_err(|_|"signature".to_owned())?;previous=identity(x)?;issued=x.body.issued;revision=Some(x.body.revision);index+=1;}}Ok(())};
 check(&state,0)?;for line in data.split_inclusive(|b|*b==b'\n'){let f:Value=serde_json::from_slice(line).map_err(|e|e.to_string())?;let event:Event=serde_json::from_value(f["event"].clone()).map_err(|e|e.to_string())?;state=p::advance(e,&state,&event)?;need(f["head"]==state.journal_head&&f["revision"]==state.projection.revision,"frame")?;offset+=line.len();check(&state,offset)?;}
 need(index==chain.len()&&revision==Some(state.projection.revision)&&now-issued<=300&&previous==anchor_pin,"final checkpoint")?;
 need(p::project(e,journal.snapshot())?==state.projection&&p::inspect(snapshot,e,storage_pin)?==state,"journal snapshot parity")?;
 Ok(Review{revision:state.projection.revision,checkpoints:index,journal_head:state.journal_head.clone(),projection:p::identity(&state.projection)?,storage:storage_pin.into(),anchor:anchor_pin.into(),admission:"HOLD",execution_authorized:false,capacity_reserved:false,source_authenticated:false,independent_operational_custody:false})
}
