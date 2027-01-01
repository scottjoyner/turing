//! Historical receipt reconciliation; never an admission or capacity authority.
use serde::{Serialize,Deserialize};
use crate::{turing_inventory_anchor as a,turing_reservation_review as d};
type R<T>=Result<T,String>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn parse<T:serde::de::DeserializeOwned>(raw:&str)->R<T>{need(raw.len()<=16384,"receipt size")?;serde_json::from_str(raw).map_err(|e|e.to_string())}
fn identity(domain:&str,raw:&str)->String{let mut b=domain.as_bytes().to_vec();b.push(0);b.extend(raw.as_bytes());a::sha(&b)}
#[derive(Serialize,Deserialize,Debug,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
struct Common{revision:u64,checkpoints:usize,journal_head:String,projection:String,storage:String,anchor:String,admission:String,execution_authorized:bool,capacity_reserved:bool,source_authenticated:bool,independent_operational_custody:bool}
#[derive(Serialize,Deserialize,Debug)]
#[serde(deny_unknown_fields)]
struct A{schema:String,common:Common,recovered_snapshot_sha256:String,scenario_scope:String,scenario_history:String,scenario_anchor:String,scenario_registry:String,scenario_prefixes:String,custody_a:String,custody_b:String,scenario_revision:u64,scenario_checkpoint_count:usize,alternative_scenarios:bool,distinct_custody_encodings:bool,atomic_cross_store:bool,source_authenticated:bool,capacity_reserved:bool,execution_authorized:bool,admission:String}
#[derive(Serialize,Deserialize,Debug)]
#[serde(deny_unknown_fields)]
struct B{schema:String,request:String,common_revision:u64,common_checkpoints:usize,common_journal:String,common_projection:String,common_storage:String,common_anchor:String,scenario_revision:u64,scenario_scope:String,scenario_registry:String,scenario_prefixes:String,scenario_anchor:String,scenario_custody:String,same_inventory_claim:bool,shared_physical_pool:bool,independent_operational_custody:bool,source_authenticated:bool,execution_authorized:bool,capacity_reserved:bool,verdict_reuse_authorized:bool,admission:String}
#[derive(Serialize,Deserialize,Debug)]
#[serde(deny_unknown_fields)]
struct Request{common_bundle:String,common_result:String,common_chain:String,common_key:String,common_anchor:String,common_storage:String,scenario_history:String,scenario_registry:String,scenario_chain:String,scenario_key:String,scenario_anchor:String,scenario_custody:String,fixture_now:u64}
#[derive(Serialize,Debug,PartialEq,Eq)]
pub struct Receipt{pub schema:String,pub review:String,pub provenance:String,pub request:String,pub common_revision:u64,pub common_checkpoints:usize,pub common_journal:String,pub common_projection:String,pub common_storage:String,pub common_anchor:String,pub scenario_revision:u64,pub scenario_scope:String,pub scenario_history:String,pub scenario_registry:String,pub scenario_prefixes:String,pub scenario_anchor:String,pub matched_custody:String,pub alternate_custody:String,pub recovery_snapshot:String,pub historical_correspondence:bool,pub independent_operational_custody:bool,pub shared_physical_pool:bool,pub source_authenticated:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub verdict_reuse_authorized:bool,pub admission:String}
impl Receipt{pub fn identity(&self)->R<String>{d::digest("turing/provenance-reconciliation/v1",self)}}
pub fn reconcile(review:&str,review_pin:&str,provenance:&str,provenance_pin:&str,request:&str,request_pin:&str)->R<Receipt>{
 need([review,provenance,request].iter().all(|x|x.len()<=16384),"input size")?;
 need(identity("turing/composite-research-review/v1",review)==review_pin&&identity("turing/composite-provenance-receipt/v1",provenance)==provenance_pin&&identity("turing/composite-provenance-request/v1",request)==request_pin,"receipt/request pin")?;
 let x:A=parse(review)?;let y:B=parse(provenance)?;let q:Request=parse(request)?;
 need(serde_json::to_string(&x).map_err(|e|e.to_string())?==review&&serde_json::to_string(&y).map_err(|e|e.to_string())?==provenance&&serde_json::to_string(&q).map_err(|e|e.to_string())?==request,"noncanonical input")?;
 need(x.schema=="turing.composite-research-review.v1"&&y.schema=="turing.composite-provenance.v1"&&y.request==request_pin,"schema/request binding")?;
 need(x.admission=="HOLD"&&x.common.admission=="HOLD"&&y.admission=="HOLD"&&x.alternative_scenarios&&x.distinct_custody_encodings&&!x.atomic_cross_store&&!x.source_authenticated&&!x.capacity_reserved&&!x.execution_authorized&&!x.common.source_authenticated&&!x.common.capacity_reserved&&!x.common.execution_authorized&&!x.common.independent_operational_custody&&!y.same_inventory_claim&&!y.shared_physical_pool&&!y.independent_operational_custody&&!y.source_authenticated&&!y.execution_authorized&&!y.capacity_reserved&&!y.verdict_reuse_authorized,"authority boundary")?;
 need([&x.common.journal_head,&x.common.projection,&x.common.storage,&x.common.anchor,&x.recovered_snapshot_sha256,&x.scenario_scope,&x.scenario_history,&x.scenario_anchor,&x.scenario_registry,&x.scenario_prefixes,&x.custody_a,&x.custody_b,&q.common_bundle,&q.common_result,&q.common_chain,&q.common_key,&q.common_anchor,&q.common_storage,&q.scenario_history,&q.scenario_registry,&q.scenario_chain,&q.scenario_key,&q.scenario_anchor,&q.scenario_custody].iter().all(|v|pin(v)),"digest encoding")?;
 need(x.common.revision==y.common_revision&&x.common.checkpoints==y.common_checkpoints&&x.common.journal_head==y.common_journal&&x.common.projection==y.common_projection&&x.common.storage==y.common_storage&&x.common.anchor==y.common_anchor,"common correspondence")?;
 need(x.scenario_revision==y.scenario_revision&&x.scenario_scope==y.scenario_scope&&x.scenario_registry==y.scenario_registry&&x.scenario_prefixes==y.scenario_prefixes&&x.scenario_anchor==y.scenario_anchor&&x.custody_b==y.scenario_custody&&x.custody_a!=x.custody_b,"scenario correspondence")?;
 need(x.common.anchor==q.common_anchor&&x.common.storage==q.common_storage&&x.scenario_history==q.scenario_history&&x.scenario_anchor==q.scenario_anchor&&x.custody_b==q.scenario_custody,"request correspondence")?;
 need(x.common.revision==96&&x.common.checkpoints==13&&x.scenario_revision==37&&x.scenario_checkpoint_count==38&&q.fixture_now==1798826000,"historical fixture scope")?;
 Ok(Receipt{schema:"turing.provenance-reconciliation.v1".into(),review:review_pin.into(),provenance:provenance_pin.into(),request:request_pin.into(),common_revision:y.common_revision,common_checkpoints:y.common_checkpoints,common_journal:y.common_journal,common_projection:y.common_projection,common_storage:y.common_storage,common_anchor:y.common_anchor,scenario_revision:y.scenario_revision,scenario_scope:y.scenario_scope,scenario_history:x.scenario_history,scenario_registry:y.scenario_registry,scenario_prefixes:y.scenario_prefixes,scenario_anchor:y.scenario_anchor,matched_custody:y.scenario_custody,alternate_custody:x.custody_a,recovery_snapshot:x.recovered_snapshot_sha256,historical_correspondence:true,independent_operational_custody:false,shared_physical_pool:false,source_authenticated:false,capacity_reserved:false,execution_authorized:false,verdict_reuse_authorized:false,admission:"HOLD".into()})
}
