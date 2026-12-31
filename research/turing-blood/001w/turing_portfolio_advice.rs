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
