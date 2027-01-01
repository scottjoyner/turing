//! Historical planning report only. No scheduler, resource reservation or execution interface.
use crate::{turing_composite_review as c,turing_reservation_review as r};
use serde::{Serialize,Deserialize};
use std::path::Path;
type R<T>=Result<T,String>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]
pub struct Request{pub schema:String,pub provenance:String,pub workload:String,pub memory_bytes:u64,pub cpu_millis:u64,pub slots:u64,pub fixture_only:bool}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Report{pub schema:&'static str,pub request:String,pub provenance:String,pub workload:String,pub requested:[u64;3],pub reasons:Vec<&'static str>,pub admission:&'static str,pub capacity_assessed:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub dispatch_created:bool}
pub fn request_id(q:&Request)->R<String>{r::digest("turing/planning-review-request/v1",q)}
pub fn report_id(q:&Report)->R<String>{r::digest("turing/planning-review-report/v1",q)}
pub fn review(root:&Path,pins:&c::Pins,q:&Request,expected:&str)->R<Report>{
 need(q.schema=="turing.planning-review-request.v1"&&q.fixture_only&&q.workload.len()<=64&&!q.workload.is_empty()&&q.workload.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_'),"request contract")?;
 need(q.memory_bytes>0&&q.memory_bytes<=48*1073741824&&q.cpu_millis>0&&q.cpu_millis<=32000&&q.slots>0&&q.slots<=32,"fixture request bounds")?;
 need(request_id(q)?==expected,"request pin")?;
 let p=c::verify(root,pins)?;need(p.identity()?==q.provenance,"provenance pin")?;
 need(p.admission=="HOLD"&&p.common.admission=="HOLD"&&p.alternative_scenarios&&p.distinct_custody_encodings&&!p.atomic_cross_store&&!p.source_authenticated&&!p.capacity_reserved&&!p.execution_authorized&&!p.common.source_authenticated&&!p.common.independent_operational_custody&&!p.common.capacity_reserved&&!p.common.execution_authorized,"historical provenance contract")?;
 Ok(Report{schema:"turing.planning-review-report.v1",request:expected.into(),provenance:q.provenance.clone(),workload:q.workload.clone(),requested:[q.memory_bytes,q.cpu_millis,q.slots],reasons:vec!["HISTORICAL_EVIDENCE_ONLY","NO_INDEPENDENT_OPERATIONAL_AUTHORITY","NO_TRUSTED_OPERATIONAL_CLOCK","NO_FRESH_AUTHENTICATED_CAPACITY","SHARED_POOL_UNQUALIFIED","NO_DISPATCH_CONTRACT"],admission:"HOLD",capacity_assessed:false,capacity_reserved:false,execution_authorized:false,dispatch_created:false})
}
pub fn verify(root:&Path,pins:&c::Pins,q:&Request,req:&str,report:&Report,expected:&str)->R<()>{need(report_id(report)?==expected&&review(root,pins,q,req)?==*report,"report commitment")}
