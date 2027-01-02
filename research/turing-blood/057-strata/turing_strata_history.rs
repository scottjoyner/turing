//! Historical evidence review through native Strata dual evaluation; never admission.
use crate::{turing_seismic_history as h,turing_reservation_review as d,Dispatcher,Instruction,Plan,SourcePin,PinnedBinding,SourceValue,NodeValue,Verification};
use serde::{Serialize,Deserialize};
use sha2::{Digest,Sha256};
type R<T>=Result<T,String>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn hash(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn hex(b:&[u8])->String{b.iter().map(|v|format!("{v:02x}")).collect()}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
#[derive(Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Request{pub schema:String,pub seismic_request:String,pub seismic_receipt:String,pub journal_review:String,pub fixture_only:bool}
impl Request{pub fn identity(&self)->R<String>{d::digest("turing/strata-history-request/v1",self)}}
#[derive(Debug,Serialize,PartialEq,Eq)]
pub struct Receipt{pub schema:String,pub request:String,pub seismic_request:String,pub seismic_receipt:String,pub journal_review:String,pub graph:String,pub reconciliation:String,pub reviewed:Vec<String>,pub plan:String,pub pinned_sources:String,pub input_sha256:String,pub output_sha256:String,pub verification:String,pub checks:Vec<bool>,pub reasons:Vec<String>,pub admission:String,pub capacity_assessed:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub dispatch_created:bool,pub verdict_reuse_authorized:bool}
impl Receipt{pub fn identity(&self)->R<String>{d::digest("turing/strata-history-receipt/v1",self)}}
pub fn review(e:h::Evidence<'_>,raw:&str,expected:&str,seismic_raw:&str,seismic_receipt_raw:&str)->R<Receipt>{
 need(raw.len()<=4096&&seismic_raw.len()<=4096&&seismic_receipt_raw.len()<=16384,"bounded input")?;
 let q:Request=serde_json::from_str(raw).map_err(|e|e.to_string())?;
 need(serde_json::to_string(&q).map_err(|e|e.to_string())?==raw&&q.identity()?==expected,"canonical request pin")?;
 need(q.schema=="turing.strata-history-request.v1"&&q.fixture_only&&q.journal_review==e.journal_review&&[&q.seismic_request,&q.seismic_receipt,&q.journal_review].iter().all(|p|pin(p)),"historical contract")?;
 let anchor=e.anchor.prefix_sha256.clone();
 let prior=h::review(e,seismic_raw,&q.seismic_request)?;
 need(prior.identity()?==q.seismic_receipt&&serde_json::to_string(&prior).map_err(|e|e.to_string())?==seismic_receipt_raw,"exact seismic receipt")?;
 let upstream:h::Request=serde_json::from_str(seismic_raw).map_err(|e|e.to_string())?;
 let ids:Vec<_>=prior.reviewed.iter().map(|b|b.receipt.clone()).collect();
 let flags=[prior.capacity_assessed,prior.capacity_reserved,prior.execution_authorized,prior.dispatch_created,prior.verdict_reuse_authorized].iter().filter(|x|**x).count();
 let expected_reasons=["HISTORICAL_EVIDENCE_ONLY","NO_INDEPENDENT_OPERATIONAL_AUTHORITY","NO_TRUSTED_OPERATIONAL_CLOCK","NO_FRESH_AUTHENTICATED_CAPACITY","SHARED_POOL_UNQUALIFIED","NO_DISPATCH_CONTRACT"];
 need(prior.admission=="HOLD"&&prior.reasons.iter().map(String::as_str).eq(expected_reasons)&&ids==upstream.receipts&&flags==0,"non-authorizing upstream contract")?;
 // Three comparisons: exact selection cardinality, zero authority flags, exact reason count.
 let plan=Plan{instructions:vec![Instruction::Source{id:1},Instruction::Source{id:2},Instruction::Source{id:3},Instruction::Source{id:4},Instruction::Source{id:5},Instruction::Source{id:6},Instruction::Equal{left:0,right:1},Instruction::Equal{left:2,right:3},Instruction::Equal{left:4,right:5}],outputs:vec![6,7,8]};
 let mut binding=PinnedBinding::new();
 for (i,n) in [ids.len(),upstream.receipts.len(),flags,0,prior.reasons.len(),expected_reasons.len()].into_iter().enumerate(){
  let id=(i+1) as u32;
  binding.insert(id,SourcePin{query_identity:hash(format!("turing/strata-history/source/v1:{}:{id}",q.seismic_request).as_bytes()),version:1,snapshot_id:hash(anchor.as_bytes()),evidence_receipt:hash(format!("{}:{}:{id}:{n}",q.seismic_receipt,q.journal_review).as_bytes()),value:SourceValue::Integer(n as i64)});
 }
 let dispatcher=Dispatcher::new(2).map_err(|e|format!("{e:?}"))?;
 let native=dispatcher.dispatch_pinned(&plan,&[binding.clone()],None).map_err(|e|e.to_string())?;
 need(native.execution.verification==Verification::DualEvaluation&&native.execution.results.len()==1,"dual evaluation")?;
 let values=&native.execution.results[0];
 need(values.len()==9&&(6..9).all(|i|values[i]==NodeValue::Boolean(true)),"native comparison")?;
 dispatcher.replay_pinned(&plan,&[binding],None,&native).map_err(|e|e.to_string())?;
 Ok(Receipt{schema:"turing.strata-history-receipt.v1".into(),request:expected.into(),seismic_request:q.seismic_request,seismic_receipt:q.seismic_receipt,journal_review:q.journal_review,graph:prior.graph,reconciliation:prior.reconciliation,reviewed:ids,plan:native.execution.plan_id.to_hex(),pinned_sources:hex(&native.provenance_sha256),input_sha256:hex(&native.execution.input_sha256),output_sha256:hex(&native.execution.output_sha256),verification:"DualEvaluation".into(),checks:vec![true;3],reasons:prior.reasons,admission:"HOLD".into(),capacity_assessed:false,capacity_reserved:false,execution_authorized:false,dispatch_created:false,verdict_reuse_authorized:false})
}
