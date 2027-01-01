//! Read-only historical evidence composition. No operational scheduling authority.
use crate::{turing_inventory_anchor as a,turing_reservation_review as d,turing_review_inventory::Evidence,turing_projection_checkpoint as common,turing_scenario_checkpoint as c,turing_scenario_custody as s,turing_scenario_custody_alt as alt};
use serde::Serialize;
use std::{path::Path,collections::BTreeMap};
type R<T>=Result<T,String>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn read(p:&Path,name:&str,max:u64,pin:&str)->R<Vec<u8>>{let b=a::read_bound(&p.join(name),max)?;need(a::sha(&b)==pin,"external input pin")?;Ok(b)}
fn parse<T:serde::de::DeserializeOwned>(b:&[u8])->R<T>{serde_json::from_slice(b).map_err(|e|e.to_string())}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Pins{
 pub common_key:String,pub common_anchor:String,pub common_storage:String,pub scenario_key:String,pub scenario_anchor:String,pub custody_a:String,pub custody_b:String,pub now:u64,
}
#[derive(Debug,Serialize,PartialEq,Eq)]
pub struct Receipt{pub schema:String,pub common:common::Review,pub recovered_snapshot_sha256:String,pub scenario_scope:String,pub scenario_history:String,pub scenario_anchor:String,pub scenario_registry:String,pub scenario_prefixes:String,pub custody_a:String,pub custody_b:String,pub scenario_revision:u64,pub scenario_checkpoint_count:usize,pub alternative_scenarios:bool,pub distinct_custody_encodings:bool,pub atomic_cross_store:bool,pub source_authenticated:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
impl Receipt{pub fn identity(&self)->R<String>{d::digest("turing/composite-research-review/v1",self)}}
pub fn verify(root:&Path,pins:&Pins)->R<Receipt>{
 let common_root=root.join("common");
 let bp="3a39e29cb4e5450b801805f148b54a3c5374163b501ea280a65a8da07b52519e";let rp="80d00ce6f43ad97bd1e0f1d7963fbbb2f4bb30496f04e3eefdc633de33ebe112";
 let e=Evidence::new(&read(&common_root,"bundle.json",2097152,bp)?,&read(&common_root,"result.json",16777216,rp)?,bp,rp)?;
 let chain:Vec<common::Signed>=parse(&read(&common_root,"chain.json",262144,"7d57f90a3f994c7f5ab48faaab82b844907f51ec8e293e34237095fda4ec4319")?)?;
 let key=a::unhex(std::str::from_utf8(&a::read_bound(&common_root.join("public.hex"),64)?).map_err(|e|e.to_string())?,32)?;
 let journal=common_root.join("journal/inventory.jsonl");
 let journal_bytes=read(&common_root,"journal/inventory.jsonl",262144,"1160a56358335dc804ae242c0e6af59653aacda4f7068c858ef2fbc57cdaae90")?;
 let review=common::verify(&e,&journal,&common_root.join("snapshot"),&chain,&key,&pins.common_key,&pins.common_anchor,&pins.common_storage,pins.now)?;
 need(review.revision==96&&review.checkpoints==13,"common inventory")?;
 let snapshot_pin="ba43ae332809985972cec01df198ff7aec55f9a96043b553ac302b6a64c576b2";
 let snapshot=read(&common_root,"snapshot/snapshot.json",524288,snapshot_pin)?;
 for name in ["intent/snapshot.json","published/snapshot.json"]{need(read(&common_root,name,524288,snapshot_pin)?==snapshot,"recovery snapshot mismatch")?;}
 let recovery:serde_json::Value=parse(&read(&common_root,"recovery.json",65536,"1816e551da0d70a2e16b80f47e710d3ce349baa539291d4befad8f889fc85ec7")?)?;
 need(recovery["status"]=="PASS"&&recovery["admission"]=="HOLD"&&recovery["execution_authorized"]==false&&recovery["anchor"]==review.anchor&&recovery["next"]==review.storage&&recovery["journal_sha256"]==a::sha(&journal_bytes)&&recovery["revision_after"]==96,"recovery provenance")?;
 let rec=recovery["recoveries"].as_array().ok_or("recovery inventory")?;need(rec.len()==2&&rec.iter().all(|x|x["idempotent"]==true&&x["snapshot_sha256"]==snapshot_pin&&x["storage"]==review.storage),"recovery receipts")?;
 let hp="8b3b074699bfee75a22d44a338e392f5047fedc0c22efa95ab45b52746ff33d3";let fp="0f8a4a12f8d3cbdaf56afd201a020b2b71f0adcf2a85770de8e31f05224eb37a";let cp="0edb1e1b9093365a1bc2c58d920415a1ba6c2dc9734cf525c87e2d816208d6a1";
 let history=read(root,"scenario-history.json",524288,hp)?;let final_raw=read(root,"final-registry.json",65536,fp)?;let chain_raw=read(root,"checkpoint-chain.json",262144,cp)?;
 let mut accounts=BTreeMap::new();
 for i in [3,5,6,7]{let b=a::read_bound(&root.join(format!("accounts/{i}/account.jsonl")),131072)?;let k=std::str::from_utf8(b.split(|x|*x==b'\n').next().ok_or("account")?).map_err(|e|e.to_string())?.to_owned();need(accounts.insert(k,b).is_none(),"duplicate account")?;}
 let v=c::prepare(&history,hp,&final_raw,fp,&accounts)?;
 let chain:Vec<c::Signed>=parse(&chain_raw)?;let public=a::unhex(std::str::from_utf8(&a::read_bound(&root.join("public.hex"),64)?).map_err(|e|e.to_string())?,32)?;
 let va=s::VerifiedChain::new(&v,&chain,&public,&pins.scenario_key,&pins.scenario_anchor,pins.now)?;
 let sa=s::inspect(&root.join("custody"),&va,&pins.custody_a)?.ok_or("missing custody")?;
 let vb=alt::Prepared::open(&history,hp,&final_raw,fp,&accounts,&chain_raw,cp,&public,&pins.scenario_key,&pins.scenario_anchor,pins.now)?;
 let sb=alt::inspect(&root.join("scenario-alt"),&vb,&pins.custody_b)?;
 // Reconstruct every custody A commitment, not just its final externally supplied pin.
 let mut prior="0".repeat(64);
 for i in 0..38 {prior=s::identity(&va.candidate(i,&prior)?)?;}
 need(prior==pins.custody_a&&vb.head(37)?==pins.custody_b,"custody chain reconstruction")?;
 need(sa.revision==37&&sb.revision==37&&sa.scope==sb.scope&&sa.history_pin==sb.history_pin&&sa.key_pin==sb.key_pin&&sa.checkpoint==sb.anchor&&sa.registry_state==sb.registry&&sa.prefixes==sb.prefixes&&sa.alternative_scenarios&&sb.alternative_scenarios&&pins.custody_a!=pins.custody_b,"custody semantic correspondence")?;
 Ok(Receipt{schema:"turing.composite-research-review.v1".into(),common:review,recovered_snapshot_sha256:snapshot_pin.into(),scenario_scope:sa.scope,scenario_history:sa.history_pin,scenario_anchor:sa.checkpoint,scenario_registry:sa.registry_state,scenario_prefixes:sa.prefixes,custody_a:pins.custody_a.clone(),custody_b:pins.custody_b.clone(),scenario_revision:37,scenario_checkpoint_count:38,alternative_scenarios:true,distinct_custody_encodings:true,atomic_cross_store:false,source_authenticated:false,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()})
}
