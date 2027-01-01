//! Bind two independently validated historical inventories; never assert equivalence or admission.
use crate::{turing_kernel_review as k,turing_review_handoff::inventory::{self as q,durable},turing_inventory_anchor as a,turing_anchor_custody as c,turing_review_inventory::Evidence};
use serde::{Deserialize,Serialize};use std::path::Path;
type R<T>=Result<T,String>;
fn need(v:bool,m:&str)->R<()>{if v{Ok(())}else{Err(m.into())}}
fn domain<T:Serialize>(d:&[u8],x:&T)->R<String>{let mut b=d.to_vec();b.extend(serde_json::to_vec(x).map_err(|e|e.to_string())?);Ok(a::sha(&b))}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub struct Request{pub snapshot_head:String,pub snapshot_bundle:String,pub signed_bundle:String,pub signed_result:String,pub signed_key:String,pub signed_anchor:String,pub custody_head:String,pub fixture_now:u64}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]pub struct Receipt{pub schema:&'static str,pub request:String,pub snapshot_head:String,pub snapshot_revision:u64,pub snapshot_entries:usize,pub signed_head:String,pub signed_revision:u64,pub signed_genesis:String,pub signed_anchor:String,pub verified_anchors:usize,pub custody_head:String,pub same_inventory_claim:bool,pub independent_operational_custody:bool,pub source_authenticated:bool,pub execution_authorized:bool,pub capacity_reserved:bool,pub verdict_reuse_authorized:bool,pub admission:&'static str}
pub fn request_id(r:&Request)->R<String>{domain(b"magnitude/turing-inventory-composite-request/v1\0",r)}
pub fn receipt_id(r:&Receipt)->R<String>{domain(b"magnitude/turing-inventory-composite-receipt/v1\0",r)}
pub fn review(root:&Path,ctx:&k::prepared::Prepared,r:&Request,expected:&str)->R<Receipt>{
 need(request_id(r)?==expected,"request pin")?;
 let b=a::read_bound(&root.join("snapshot-bundle.json"),65536)?;need(a::sha(&b)==r.snapshot_bundle,"snapshot bundle")?;
 let s=durable::inspect_prepared(&root.join("inventory"),&root.join("archive"),&b,ctx,&r.snapshot_head)?;need(q::inventory_head(&s)?==r.snapshot_head,"snapshot pin")?;
 let p=root.join("signed");let b=a::read_bound(&p.join("bundle.json"),2097152)?;let v=a::read_bound(&p.join("result.json"),16777216)?;let e=Evidence::new(&b,&v,&r.signed_bundle,&r.signed_result)?;let gen=e.genesis()?;
 let chain:Vec<a::Anchor>=serde_json::from_slice(&a::read_bound(&p.join("anchor-fixture/chain.json"),262144)?).map_err(|e|e.to_string())?;
 let key=String::from_utf8(a::read_bound(&p.join("anchor-fixture/public.hex"),128)?).map_err(|e|e.to_string())?;let key=a::unhex(key.trim(),32)?;
 let signed=a::verify(&e,&p.join("ledger/inventory.jsonl"),&chain,&key,&r.signed_key,&r.signed_anchor,r.fixture_now)?;
 let custody=c::inspect(&p.join("custody"),&r.custody_head)?.ok_or("custody missing")?;let last=chain.last().ok_or("anchor missing")?;
 need(custody.evidence_genesis==gen&&custody.key_pin==r.signed_key&&custody.anchor==signed.anchor&&custody.head==signed.head&&custody.revision==signed.revision&&custody.chain_len==signed.verified_anchors&&custody.issued==last.body.issued,"custody/anchor mismatch")?;
 need(!signed.execution_authorized&&!signed.capacity_reserved&&!signed.source_authenticated&&signed.admission=="HOLD"&&s.entries.values().all(|x|!x.execution_authorized&&!x.capacity_reserved&&!x.source_authenticated&&!x.verdict_reuse_authorized&&x.admission=="HOLD"),"authority")?;
 Ok(Receipt{schema:"magnitude.turing-inventory-composite.v1",request:expected.into(),snapshot_head:r.snapshot_head.clone(),snapshot_revision:s.revision,snapshot_entries:s.entries.len(),signed_head:signed.head,signed_revision:signed.revision,signed_genesis:gen,signed_anchor:signed.anchor,verified_anchors:signed.verified_anchors,custody_head:r.custody_head.clone(),same_inventory_claim:false,independent_operational_custody:false,source_authenticated:false,execution_authorized:false,capacity_reserved:false,verdict_reuse_authorized:false,admission:"HOLD"})
}
pub fn verify(root:&Path,ctx:&k::prepared::Prepared,r:&Request,request:&str,receipt:&Receipt,expected:&str)->R<()>{need(receipt_id(receipt)?==expected&&review(root,ctx,r,request)?==*receipt,"receipt mismatch")}
