use magnitude_strata_knowledge::{turing_strata_history as t,turing_seismic_history as h,turing_planning_consumer as c,turing_planning_graph as g,turing_inventory_anchor as a};
use sensorgraft::journal::JournalRevisionAnchor as Anchor;
use serde_json::{Value,json};
use std::{fs,path::Path};
fn s(v:&Value,k:&str)->String{v[k].as_str().unwrap().to_owned()}
fn hash(domain:&str,raw:&str)->String{let mut b=domain.as_bytes().to_vec();b.push(0);b.extend(raw.as_bytes());a::sha(&b)}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert_eq!(args.len(),2);let p=Path::new(&args[1]);
 let load=|n:&str,pin:&str|->Result<Value,Box<dyn std::error::Error>>{let b=fs::read(p.join(n))?;assert_eq!(a::sha(&b),pin);Ok(serde_json::from_slice(&b)?)};
 let x=load("inputs/051.json","55b92e827f0509d307d9e4d1819c302e48d56bd792920336016921eefba90676")?;
 let y=load("inputs/002u.json","50de0500ab1c0465bd6bcbf08cda45e830fb98a8292de5bdec73a0c4d89a319e")?;
 let z=load("inputs/053.json","6b5160d377fc6a9632a8bd8481a2bb555e063c3cbfbe7051849d69046232961a")?;
 let prior=load("evidence/055-qualification.json","5196b5a8690f0eafa2a796753fa85bfd75d75d6e5a7f4b9f0dd1e72be332e070")?;
 let review:Value=serde_json::from_str(&s(&prior,"receipt_raw"))?;
 let anchor:Anchor=serde_json::from_value(load("evidence/anchor-2.json","e3bda276b9672f591373f7681479005d37e7b125dbd59e45c7e57d8234a4ac0e")?)?;
 let pins:Vec<g::Binding>=serde_json::from_value(load("evidence/bindings.json","456e7b9af970ea2e7613de520eeb5426c5b17982eee6b024c53ac4afdd719437")?)?;
 assert_eq!(serde_json::to_value(&anchor)?,review["anchor"]);
 let rp=s(&z,"identity");let ctx=c::Context::open(&s(&x,"receipt_raw"),&s(&x,"identity"),&s(&y,"receipt_raw"),&s(&y,"receipt_id"),&s(&y,"request_raw"),&s(&y,"request_id"),&rp)?;
 let jr=s(&prior,"identity");let graph=s(&review,"graph");let ev=p.join("evidence");let files=["planning-a.sgj","planning-b.sgj","torn-0.sgj","torn-1.sgj","torn-2.sgj","torn-3.sgj"];
 let paths:Vec<_>=files.iter().map(|f|ev.join(f)).collect();let original:Vec<_>=paths.iter().map(fs::read).collect::<Result<_,_>>()?;
 assert!(original.iter().all(|b|a::sha(b)==anchor.prefix_sha256));
 macro_rules! evidence { ($path:expr) => { h::Evidence{path:$path,context:&ctx,reconciliation:&rp,bindings:&pins,graph:&graph,anchor:&anchor,journal_review:&jr} }; }
 let prior056:Value=serde_json::from_slice(&fs::read(ev.join("056-qualification.json"))?)?;
 let mut rows=vec![];let mut verified=0;let mut controls=0;
 for row in prior056["rows"].as_array().unwrap(){
  let sr=s(row,"request_raw");let sp=s(row,"request_id");let rr=s(row,"receipt_raw");let rid=s(row,"receipt_id");
  let q=t::Request{schema:"turing.strata-history-request.v1".into(),seismic_request:sp.clone(),seismic_receipt:rid.clone(),journal_review:jr.clone(),fixture_only:true};
  let raw=serde_json::to_string(&q)?;let qp=q.identity()?;
  let first=t::review(evidence!(&paths[0]),&raw,&qp,&sr,&rr)?;verified+=1;
  for path in &paths[1..]{assert_eq!(first,t::review(evidence!(path),&raw,&qp,&sr,&rr)?);verified+=1;}
  assert_eq!(first.admission,"HOLD");assert!(!first.execution_authorized&&!first.capacity_reserved&&!first.dispatch_created&&!first.verdict_reuse_authorized&&!first.capacity_assessed);
  assert!(t::review(evidence!(&paths[0]),&raw,&"0".repeat(64),&sr,&rr).is_err());controls+=1;
  for bad in [format!(" {raw}"),raw.replace("\"fixture_only\":true","\"fixture_only\":false"),raw.replace(&rid,&"0".repeat(64)),raw.replace(&sp,&"0".repeat(64)),raw.replace(&jr,&"0".repeat(64))]{
   assert_ne!(bad,raw);assert!(t::review(evidence!(&paths[0]),&bad,&hash("turing/strata-history-request/v1",&bad),&sr,&rr).is_err());controls+=1;
  }
  for bad in [format!(" {rr}"),rr.replace("\"execution_authorized\":false","\"execution_authorized\":true"),rr.replace("\"admission\":\"HOLD\"","\"admission\":\"ALLOW\"")]{
   assert_ne!(bad,rr);assert!(t::review(evidence!(&paths[0]),&raw,&qp,&sr,&bad).is_err());controls+=1;
  }
  rows.push(json!({"mask":row["mask"],"request_raw":raw,"request_id":qp,"receipt_raw":serde_json::to_string(&first)?,"receipt_id":first.identity()?}));
 }
 for (path,b) in paths.iter().zip(&original){assert_eq!(*b,fs::read(path)?);}
 println!("{}",json!({"status":"PASS","subsets":rows.len(),"native_reviews":verified,"dual_replays":verified,"refusals":controls,"rows":rows,"admission":"HOLD"}));Ok(())
}
