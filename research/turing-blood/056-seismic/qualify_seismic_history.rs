use magnitude_strata_knowledge::{turing_seismic_history as h,turing_planning_consumer as c,turing_planning_graph as g,turing_inventory_anchor as a};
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
 let mut rows=vec![];let mut verified=0;
 for mask in 1..8{
  let ids:Vec<_>=pins.iter().enumerate().filter(|(i,_)|mask&(1<<i)!=0).map(|(_,b)|b.receipt.clone()).collect();
  let q=h::Request{schema:"turing.seismic-history-request.v1".into(),journal_review:jr.clone(),receipts:ids,fixture_only:true};
  let raw=serde_json::to_string(&q)?;let qp=q.identity()?;
  let first=h::review(evidence!(&paths[0]),&raw,&qp)?;verified+=1;
  for path in &paths[1..]{assert_eq!(first,h::review(evidence!(path),&raw,&qp)?);verified+=1;}
  assert_eq!(first.reviewed.iter().map(|b|&b.receipt).collect::<Vec<_>>(),q.receipts.iter().collect::<Vec<_>>());
  rows.push(json!({"mask":mask,"request_raw":raw,"request_id":qp,"receipt_raw":serde_json::to_string(&first)?,"receipt_id":first.identity()?}));
 }
 let qraw=s(&rows[6],"request_raw");let qp=s(&rows[6],"request_id");let mut controls=vec![];
 assert!(h::review(evidence!(&paths[0]),&qraw,&"0".repeat(64)).is_err());controls.push("wrong request pin");
 for (name,raw) in [("noncanonical",format!(" {qraw}")),("nonfixture",qraw.replace("\"fixture_only\":true","\"fixture_only\":false")),("unknown field",qraw.replace("\"fixture_only\":true","\"fixture_only\":true,\"dispatch\":true")),("wrong schema",qraw.replace("turing.seismic-history-request.v1","other")),("wrong journal commitment",qraw.replace(&jr,&"0".repeat(64))),("unknown receipt",qraw.replace(&pins[0].receipt,&"0".repeat(64))),("duplicate selection",qraw.replace(&pins[1].receipt,&pins[0].receipt))]{
  assert_ne!(raw,qraw);assert!(h::review(evidence!(&paths[0]),&raw,&hash("turing/seismic-history-request/v1",&raw)).is_err(),"{name}");controls.push(name);
 }
 let mut q:h::Request=serde_json::from_str(&qraw)?;q.receipts.reverse();let raw=serde_json::to_string(&q)?;assert!(h::review(evidence!(&paths[0]),&raw,&q.identity()?).is_err());controls.push("reordered selection");
 q.receipts.clear();let raw=serde_json::to_string(&q)?;assert!(h::review(evidence!(&paths[0]),&raw,&q.identity()?).is_err());controls.push("empty selection");
 for f in ["rollback.sgj","corrupt.sgj","suffix.sgj"]{let path=ev.join(f);let before=fs::read(&path)?;assert!(h::review(evidence!(&path),&qraw,&qp).is_err());assert_eq!(before,fs::read(&path)?);controls.push(f);}
 let mut e=evidence!(&paths[0]);e.graph="0000000000000000000000000000000000000000000000000000000000000000";assert!(h::review(e,&qraw,&qp).is_err());controls.push("wrong graph");
 let mut e=evidence!(&paths[0]);let mut ap=anchor.clone();ap.prefix_sha256="0".repeat(64);e.anchor=&ap;assert!(h::review(e,&qraw,&qp).is_err());controls.push("wrong anchor");
 let mut e=evidence!(&paths[0]);let mut bp=pins.clone();bp[2].receipt="0".repeat(64);e.bindings=&bp;assert!(h::review(e,&qraw,&qp).is_err());controls.push("wrong binding");
 for (path,b) in paths.iter().zip(&original){assert_eq!(*b,fs::read(path)?);}
 println!("{}",json!({"status":"PASS","subsets":7,"worker_reviews":verified,"journal_copies":files,"controls":controls,"rows":rows,"admission":"HOLD"}));Ok(())
}
