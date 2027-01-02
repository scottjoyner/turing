//! Non-authorizing Seismic worker boundary for exact historical journal reviews.
use crate::{turing_planning_consumer as c,turing_planning_graph as g,turing_planning_journal as j,turing_reservation_review as d};
use sensorgraft::journal::JournalRevisionAnchor;
use serde::{Serialize,Deserialize};
use std::{collections::BTreeSet,path::Path};
type R<T>=Result<T,String>;
const WORKER:&str="turing-historical-review";
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
#[derive(Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Request{pub schema:String,pub journal_review:String,pub receipts:Vec<String>,pub fixture_only:bool}
impl Request{pub fn identity(&self)->R<String>{d::digest("turing/seismic-history-request/v1",self)}}
pub struct Evidence<'a>{pub path:&'a Path,pub context:&'a c::Context,pub reconciliation:&'a str,pub bindings:&'a [g::Binding],pub graph:&'a str,pub anchor:&'a JournalRevisionAnchor,pub journal_review:&'a str}
#[derive(Debug,Serialize,PartialEq,Eq)]
pub struct Receipt{pub schema:String,pub request:String,pub journal_review:String,pub graph_review:String,pub graph:String,pub reconciliation:String,pub anchor:JournalRevisionAnchor,pub reviewed:Vec<g::Binding>,pub worker:String,pub reasons:Vec<String>,pub admission:String,pub capacity_assessed:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub dispatch_created:bool,pub verdict_reuse_authorized:bool}
impl Receipt{pub fn identity(&self)->R<String>{d::digest("turing/seismic-history-receipt/v1",self)}}
pub fn review(e:Evidence<'_>,raw:&str,expected_request:&str)->R<Receipt>{
 need(raw.len()<=4096,"bounded request")?;
 let q:Request=serde_json::from_str(raw).map_err(|e|e.to_string())?;
 need(serde_json::to_string(&q).map_err(|e|e.to_string())?==raw&&q.identity()?==expected_request,"canonical external request pin")?;
 need(q.schema=="turing.seismic-history-request.v1"&&q.fixture_only&&q.journal_review==e.journal_review,"historical request contract")?;
 need(e.bindings.len()==3&&(1..=3).contains(&q.receipts.len()),"historical selection bounds")?;
 let unique:BTreeSet<_>=q.receipts.iter().collect();need(unique.len()==q.receipts.len(),"duplicate selection")?;
 let selected:Vec<_>=e.bindings.iter().filter(|b|unique.contains(&b.receipt)).cloned().collect();
 need(selected.iter().map(|b|&b.receipt).eq(q.receipts.iter()),"unknown or noncanonical selection")?;
 seismic_threads::run(WORKER,move||{
  need(std::thread::current().name()==Some(WORKER),"worker boundary")?;
  let r=j::review(e.path,e.context,e.reconciliation,e.bindings,e.graph,e.anchor)?;
  need(r.identity()?==e.journal_review&&r.admission=="HOLD"&&!r.execution_authorized&&!r.capacity_reserved&&!r.dispatch_created&&!r.verdict_reuse_authorized,"journal review commitment")?;
  Ok(Receipt{schema:"turing.seismic-history-receipt.v1".into(),request:expected_request.into(),journal_review:e.journal_review.into(),graph_review:r.graph_review,graph:r.graph,reconciliation:r.reconciliation,anchor:r.anchor,reviewed:selected,worker:WORKER.into(),reasons:["HISTORICAL_EVIDENCE_ONLY","NO_INDEPENDENT_OPERATIONAL_AUTHORITY","NO_TRUSTED_OPERATIONAL_CLOCK","NO_FRESH_AUTHENTICATED_CAPACITY","SHARED_POOL_UNQUALIFIED","NO_DISPATCH_CONTRACT"].iter().map(|s|s.to_string()).collect(),admission:"HOLD".into(),capacity_assessed:false,capacity_reserved:false,execution_authorized:false,dispatch_created:false,verdict_reuse_authorized:false})
 })
}
