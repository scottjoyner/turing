//! Read-only Magnitude-facing cost advisory, not a placement or execution permit.
use super::*;
use serde::{Serialize,Deserialize};
const MIN_SAMPLES:u64=30;
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Policy{pub manifest:String,pub requested_comparisons:u64,pub budget_us:u64,pub minimum_samples:u64}
#[derive(Clone,Debug,Default,Serialize,Deserialize,PartialEq,Eq)]
pub struct Cost{pub comparisons:u64,pub committed:u64,pub aborted:u64,pub mismatches:u64,pub errors:u64,pub elapsed_us:u64,pub maximum_us:u64,pub zero_time:u64}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="SCREAMING_SNAKE_CASE")]
pub enum Advisory{Hold,Defer,Review}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
pub struct Receipt{pub schema:String,pub authority:String,pub session:String,pub module:String,pub history_head:String,pub policy:Policy,pub observed:Cost,pub by_manifest:BTreeMap<String,Cost>,pub reported_dropped_high_water:u64,pub ticket_gaps:bool,pub estimated_us:Option<u64>,pub advisory:Advisory,pub reasons:Vec<String>,pub execution_authorized:bool,pub safe_to_skip:Vec<String>}
fn add(c:&mut Cost,r:&Value)->Result<()>{let elapsed=integer(r,"elapsedUs")?;c.comparisons+=1;c.elapsed_us=c.elapsed_us.checked_add(elapsed).ok_or_else(||Error::Invalid("cost overflow".into()))?;c.maximum_us=c.maximum_us.max(elapsed);if elapsed==0{c.zero_time+=1}if r["outcome"]=="committed"{c.committed+=1}else{c.aborted+=1}match r["comparison"].as_str(){Some("match")=>{},Some("mismatch")=>c.mismatches+=1,Some("error")=>c.errors+=1,_=>return Err(Error::Invalid("comparison".into()))}Ok(())}
fn classify(target:Option<&Cost>,all:&Cost,dropped:u64,gaps:bool,p:&Policy)->(Option<u64>,Advisory,Vec<String>){let mut reasons=Vec::new();if dropped!=0{reasons.push("reported_observation_loss".into())}if gaps{reasons.push("ticket_gaps".into())}if all.aborted!=0{reasons.push("aborted_transactions".into())}if all.errors!=0||all.mismatches!=0{reasons.push("comparison_disagreement".into())}if target.is_none_or(|t|t.comparisons<p.minimum_samples){reasons.push("insufficient_target_samples".into())}if target.is_some_and(|t|t.zero_time!=0){reasons.push("unresolved_timer_samples".into())}let estimate=target.and_then(|t|t.maximum_us.checked_mul(p.requested_comparisons));if estimate.is_none(){reasons.push("estimate_unavailable".into())}if !reasons.is_empty(){return (estimate,Advisory::Hold,reasons)}if estimate.unwrap()>p.budget_us{return (estimate,Advisory::Defer,vec!["observed_maximum_model_exceeds_budget".into()])}(estimate,Advisory::Review,vec!["observed_maximum_model_within_budget".into()])}
/// Reviews the exact immutable graph snapshot against independent history pins before reading costs.
/// The observed maximum is a descriptive planning model, never a guaranteed upper bound.
pub fn assess(db:&Database,s:&Scope<'_>,history:&[Input<'_>],expected:&str,p:&Policy)->Result<Receipt>{
 need(s.manifests.contains(&p.manifest)&&p.requested_comparisons>0&&p.requested_comparisons<=1_000_000&&p.budget_us>0&&p.minimum_samples>=MIN_SAMPLES&&p.minimum_samples<=1024,"cost policy bounds")?;
 let verified=review(db,s,history,expected)?;let mut records=BTreeMap::new();let mut by=BTreeMap::new();let mut all=Cost::default();
 for (name,c) in names(s)?{if let Some(ns)=db.state.namespaces.get(&name){let mut local=Cost::default();for n in ns.nodes.values().filter(|n|n.labels.contains("TransactionObservation")){let r=n.properties.get("record").ok_or_else(||Error::Invalid("missing record".into()))?;need(records.insert(integer(r,"ticket")?,r.clone()).is_none(),"duplicate ticket")?;add(&mut local,r)?;add(&mut all,r)?;}by.insert(c.manifest,local);}}
 need(all.comparisons as usize==verified.unique&&all.elapsed_us==verified.elapsed_us&&all.committed==verified.committed&&all.aborted==verified.aborted,"cost parity")?;
 let gaps=records.keys().enumerate().any(|(i,t)|*t!=(i+1) as u64);let (estimated_us,advisory,reasons)=classify(by.get(&p.manifest),&all,verified.reported_dropped_high_water,gaps,p);
 Ok(Receipt{schema:"turing.magnitude.advisory-cost.v1".into(),authority:"advisory".into(),session:s.session.into(),module:s.module.into(),history_head:expected.into(),policy:p.clone(),observed:all,by_manifest:by,reported_dropped_high_water:verified.reported_dropped_high_water,ticket_gaps:gaps,estimated_us,advisory,reasons,execution_authorized:false,safe_to_skip:vec![]})
}
pub fn identity(r:&Receipt)->Result<String>{let mut raw=b"turing/magnitude/advisory-cost/v1\0".to_vec();raw.extend(serde_json::to_vec(r)?);Ok(hash(&raw))}
pub fn verify(db:&Database,s:&Scope<'_>,history:&[Input<'_>],expected:&str,p:&Policy,receipt:&Receipt,expected_receipt:&str)->Result<()>{need(hex(expected_receipt)&&identity(receipt)?==expected_receipt&&assess(db,s,history,expected,p)?==*receipt,"cost receipt mismatch")}
#[cfg(test)]mod tests{use super::*;#[test]fn synthetic_policy_branches(){let p=Policy{manifest:"a".repeat(64),requested_comparisons:10,budget_us:100,minimum_samples:30};let c=Cost{comparisons:30,committed:30,elapsed_us:300,maximum_us:10,..Cost::default()};assert_eq!(classify(Some(&c),&c,0,false,&p).1,Advisory::Review);let mut q=p.clone();q.budget_us=99;assert_eq!(classify(Some(&c),&c,0,false,&q).1,Advisory::Defer);assert_eq!(classify(Some(&c),&c,1,false,&p).1,Advisory::Hold);assert_eq!(classify(Some(&c),&c,0,true,&p).1,Advisory::Hold);let mut z=c.clone();z.zero_time=1;assert_eq!(classify(Some(&z),&z,0,false,&p).1,Advisory::Hold);let mut z=c.clone();z.errors=1;assert_eq!(classify(Some(&z),&z,0,false,&p).1,Advisory::Hold);}}
