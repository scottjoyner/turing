//! Magnitude/Strata knowledge adapter for independently reviewed Turing cost receipts.
use sensorgraft::{Database,turing_blood_registry::atomic::append::{Scope,Input,cost}};
use serde::Serialize;
use std::collections::BTreeSet;
const MAX_CANDIDATES:usize=12;
pub struct Candidate<'a>{pub id:&'a str,pub scope:&'a Scope<'a>,pub history:&'a [Input<'a>],pub head:&'a str,pub policy:&'a cost::Policy,pub receipt:&'a cost::Receipt,pub receipt_pin:&'a str}
#[derive(Debug,Serialize,PartialEq,Eq)]pub struct Choice{pub id:String,pub receipt:String,pub head:String,pub modeled_ns:Option<u64>,pub advisory:&'static str}
#[derive(Debug,Serialize,PartialEq,Eq)]pub struct Portfolio{pub schema:&'static str,pub budget_ns:u64,pub modeled_ns:u64,pub candidates:Vec<Choice>,pub selected_for_review:Vec<String>,pub admission:&'static str,pub execution_authorized:bool,pub verdict_reuse_authorized:bool}
/// Read-only candidate selection: maximize reviewable candidate count, then minimize modeled cost.
/// Estimates use historical observed maxima; no independence or execution-time guarantee.
pub fn plan(db:&Database,candidates:&[Candidate<'_>],budget_ns:u64)->Result<Portfolio,String>{
 if candidates.is_empty()||candidates.len()>MAX_CANDIDATES||budget_ns==0{return Err("portfolio bounds".into())}
 let mut ids=BTreeSet::new();let mut contexts=BTreeSet::new();let mut choices=Vec::new();let mut hold=false;
 for c in candidates{if c.id.is_empty()||c.id.len()>64||!c.id.bytes().all(|b|b.is_ascii_alphanumeric()||b"_-".contains(&b))||!ids.insert(c.id)||!contexts.insert((c.scope.session,c.scope.module,c.policy.manifest.as_str())){return Err("candidate identity or duplicate context".into())}
 cost::verify(db,c.scope,c.history,c.head,c.policy,c.receipt,c.receipt_pin).map_err(|e|e.to_string())?;
 let modeled_ns=c.receipt.estimated_us.map(|v|v.checked_mul(1000).ok_or("cost overflow")).transpose()?;
 let advisory=match c.receipt.advisory{cost::Advisory::Hold=>{hold=true;"HOLD"},cost::Advisory::Defer=>"DEFER",cost::Advisory::Review=>"REVIEW"};
 choices.push(Choice{id:c.id.into(),receipt:c.receipt_pin.into(),head:c.head.into(),modeled_ns,advisory});}
 choices.sort_by(|a,b|a.id.cmp(&b.id));let mut eligible:Vec<_>=choices.iter().filter(|c|c.advisory=="REVIEW").collect();eligible.sort_by_key(|c|(c.modeled_ns.unwrap_or(u64::MAX),c.id.as_str()));
 let mut total=0u64;let mut selected=Vec::new();if !hold{for c in eligible{let v=c.modeled_ns.ok_or("missing REVIEW estimate")?;if let Some(next)=total.checked_add(v){if next<=budget_ns{total=next;selected.push(c.id.clone())}}}}selected.sort();
 Ok(Portfolio{schema:"magnitude.turing-review-portfolio.v1",budget_ns,modeled_ns:total,candidates:choices,selected_for_review:selected,admission:"HOLD",execution_authorized:false,verdict_reuse_authorized:false})
}

// Bind the complete proposed portfolio and policy to an external request digest.
// A hash is not a signature or an independently operated trust custodian.
use sha2::{Digest,Sha256};
#[derive(Serialize)]
struct RequestEntry<'a>{id:&'a str,session:&'a str,module:&'a str,manifest:&'a str,history_head:&'a str,receipt:&'a str,policy:&'a cost::Policy}
#[derive(Serialize)]
struct Request<'a>{schema:&'static str,budget_ns:u64,candidates:Vec<RequestEntry<'a>>}
fn digest(domain:&[u8],raw:&[u8])->String{let mut h=Sha256::new();h.update(domain);h.update(raw);format!("{:x}",h.finalize())}
pub fn request_bytes(candidates:&[Candidate<'_>],budget_ns:u64)->Result<Vec<u8>,String>{
 if candidates.is_empty()||candidates.len()>MAX_CANDIDATES||budget_ns==0{return Err("request bounds".into())}
 let mut entries:Vec<_>=candidates.iter().map(|c|RequestEntry{id:c.id,session:c.scope.session,module:c.scope.module,manifest:&c.policy.manifest,history_head:c.head,receipt:c.receipt_pin,policy:c.policy}).collect();entries.sort_by(|a,b|a.id.cmp(b.id));
 if entries.windows(2).any(|w|w[0].id==w[1].id){return Err("duplicate request candidate".into())}
 serde_json::to_vec(&Request{schema:"magnitude.turing-review-request.v1",budget_ns,candidates:entries}).map_err(|e|e.to_string())
}
pub fn request_identity(candidates:&[Candidate<'_>],budget_ns:u64)->Result<String,String>{Ok(digest(b"magnitude/turing-review-request/v1\0",&request_bytes(candidates,budget_ns)?))}
#[derive(Debug,Serialize,PartialEq,Eq)]pub struct BoundPortfolio{pub request:String,pub portfolio:Portfolio}
pub fn plan_bound(db:&Database,candidates:&[Candidate<'_>],budget_ns:u64,expected_request:&str)->Result<BoundPortfolio,String>{
 if request_identity(candidates,budget_ns)?!=expected_request{return Err("external portfolio request mismatch".into())}
 Ok(BoundPortfolio{request:expected_request.into(),portfolio:plan(db,candidates,budget_ns)?})
}
pub fn bound_identity(p:&BoundPortfolio)->Result<String,String>{Ok(digest(b"magnitude/turing-review-result/v1\0",&serde_json::to_vec(p).map_err(|e|e.to_string())?))}
pub fn verify_bound(db:&Database,candidates:&[Candidate<'_>],budget_ns:u64,expected_request:&str,p:&BoundPortfolio,expected_result:&str)->Result<(),String>{if bound_identity(p)?!=expected_result||plan_bound(db,candidates,budget_ns,expected_request)?!=*p{return Err("portfolio result mismatch".into())}Ok(())}
