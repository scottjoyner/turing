use magnitude_strata_knowledge::{turing_planning_graph as g,turing_planning_journal as j,turing_planning_consumer as c,turing_inventory_anchor as a};
use sensorgraft::journal::{JournalDatabase as J,Mutation,JournalRevisionAnchor as Anchor};
use serde_json::{Value,json};
use std::{fs,path::Path};
fn s(v:&Value,k:&str)->String{v[k].as_str().unwrap().to_owned()}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert_eq!(args.len(),2);let p=Path::new(&args[1]);
 let load=|n:&str,pin:&str|->Result<Value,Box<dyn std::error::Error>>{let b=fs::read(p.join(n))?;assert_eq!(a::sha(&b),pin);Ok(serde_json::from_slice(&b)?)};
 let x=load("inputs/051.json","55b92e827f0509d307d9e4d1819c302e48d56bd792920336016921eefba90676")?;
 let y=load("inputs/002u.json","50de0500ab1c0465bd6bcbf08cda45e830fb98a8292de5bdec73a0c4d89a319e")?;
 let z=load("inputs/053.json","6b5160d377fc6a9632a8bd8481a2bb555e063c3cbfbe7051849d69046232961a")?;
 let v=load("inputs/002v.json","6542110fb27e151305dce4c99e03099627150b2f857f0dded9186a08044b82fe")?;
 let old=load("expected-002w.json","e9f743b77cb2cd9fa6ce04be0055ba19e6d800029dc4fd6f558ad69844b49a5d")?;
 let prior=load("evidence/054-qualification.json","92e565c1a77146fb2def34ce4108259ef73351231e2a09d9d2567c6e23adc9f6")?;
 let prior_review:Value=serde_json::from_str(&s(&prior,"review_raw"))?;
 let pins:Vec<g::Binding>=serde_json::from_value(load("evidence/bindings.json","456e7b9af970ea2e7613de520eeb5426c5b17982eee6b024c53ac4afdd719437")?)?;
 let rp=s(&z,"identity");let ctx=c::Context::open(&s(&x,"receipt_raw"),&s(&x,"identity"),&s(&y,"receipt_raw"),&s(&y,"receipt_id"),&s(&y,"request_raw"),&s(&y,"request_id"),&rp)?;
 let inputs:Vec<_>=v["rows"].as_array().unwrap().iter().map(|r|g::Input{request_raw:s(r,"request_raw"),report_raw:s(r,"report_raw")}).collect();
 let (ns,gr)=g::project(&ctx,&rp,&pins,&inputs)?;assert_eq!(gr.identity()?,s(&prior,"identity"));assert_eq!(gr.graph,s(&prior_review,"graph"));
 for(i,r)in old["rows"].as_array().unwrap().iter().enumerate(){assert_eq!(ns.nodes[&format!("receipt_{i}")].properties["raw"],r["raw"]);}
 let create=Mutation::CreateNamespace{name:g::NS.into(),representation:ns.representation_id.clone(),dimension:ns.dimension};
 let batch=Mutation::UpsertBatch{namespace:g::NS.into(),nodes:ns.nodes.values().cloned().collect(),edges:ns.edges.values().cloned().collect()};
 let e=p.join("evidence");let path=e.join("planning-a.sgj");assert!(!path.exists());let mut w=J::open(&path)?;assert_eq!(w.commit(create.clone())?,1);drop(w);
 let (mut w,a1)=J::open_consistent_anchored(&path,None)?;let prefix=fs::read(&path)?;assert_eq!(a1.revision,1);assert_eq!(w.commit(batch.clone())?,2);drop(w);
 let (_,a2)=J::open_consistent_anchored(&path,Some(&a1))?;let full=fs::read(&path)?;assert!(full.starts_with(&prefix));assert_eq!(a2.revision,2);
 let r=j::review(&path,&ctx,&rp,&pins,&gr.graph,&a2)?;assert_eq!(r.graph_review,gr.identity()?);assert_eq!(r,j::review(&path,&ctx,&rp,&pins,&gr.graph,&a2)?);assert_eq!(full,fs::read(&path)?);
 let path2=e.join("planning-b.sgj");assert!(!path2.exists());let mut w=J::open(&path2)?;w.commit(create.clone())?;w.commit(batch.clone())?;drop(w);assert_eq!(full,fs::read(&path2)?);assert_eq!(r,j::review(&path2,&ctx,&rp,&pins,&gr.graph,&a2)?);
 let mut controls=vec![];let mut bad=a2.clone();bad.prefix_sha256="0".repeat(64);assert!(j::review(&path,&ctx,&rp,&pins,&gr.graph,&bad).is_err());controls.push("wrong anchor digest");
 assert!(j::review(&path,&ctx,&rp,&pins,&gr.graph,&a1).is_err());controls.push("stale anchor");
 assert!(j::review(&path,&ctx,&rp,&pins,&"0".repeat(64),&a2).is_err());controls.push("wrong graph");
 let mut badpins=pins.clone();badpins[0].receipt="0".repeat(64);assert!(j::review(&path,&ctx,&rp,&badpins,&gr.graph,&a2).is_err());controls.push("wrong receipt");
 let rollback=e.join("rollback.sgj");fs::write(&rollback,&prefix)?;assert!(j::review(&rollback,&ctx,&rp,&pins,&gr.graph,&a2).is_err());controls.push("rollback");
 let suffix=e.join("suffix.sgj");fs::write(&suffix,&full)?;let mut w=J::open(&suffix)?;w.commit(Mutation::CreateNamespace{name:"extra".into(),representation:"v1".into(),dimension:1})?;drop(w);assert!(j::review(&suffix,&ctx,&rp,&pins,&gr.graph,&a2).is_err());controls.push("unreviewed suffix");
 let duplicate=e.join("duplicate.sgj");fs::write(&duplicate,&full)?;let mut w=J::open(&duplicate)?;assert!(w.commit(batch.clone()).is_err());assert_eq!(full,fs::read(&duplicate)?);controls.push("duplicate batch");
 let corrupt=e.join("corrupt.sgj");let mut bytes=full.clone();let n=bytes.len();bytes[n-1]^=1;fs::write(&corrupt,&bytes)?;assert!(J::open_consistent_anchored(&corrupt,Some(&a1)).is_err());assert!(J::recover_tail(&corrupt).is_err());assert_eq!(bytes,fs::read(&corrupt)?);controls.push("complete corrupt frame");
 let mut recoveries=vec![];
 for (i,cut) in [1usize,4,(full.len()-prefix.len())/2,full.len()-prefix.len()-1].into_iter().enumerate(){
  let f=e.join(format!("torn-{i}.sgj"));let truncated=&full[..prefix.len()+cut];fs::write(&f,truncated)?;assert!(J::open_consistent_anchored(&f,Some(&a1)).is_err());assert_eq!(truncated,fs::read(&f)?);
  // Explicit recovery of disposable synthetic copies only, after verifying exact prefix bytes.
  assert!(truncated.starts_with(&prefix));assert_eq!(J::recover_tail(&f)?,cut);assert_eq!(prefix,fs::read(&f)?);assert_eq!(J::recover_tail(&f)?,0);
  let (mut w,got)=J::open_consistent_anchored(&f,Some(&a1))?;assert_eq!(got,a1);assert_eq!(w.commit(batch.clone())?,2);drop(w);assert_eq!(full,fs::read(&f)?);assert_eq!(r,j::review(&f,&ctx,&rp,&pins,&gr.graph,&a2)?);recoveries.push(json!({"cut":cut,"trimmed":cut,"exact":true,"idempotent":true}));
 }
 assert_eq!(full,fs::read(&path)?);assert_eq!(full,fs::read(&path2)?);
 fs::write(e.join("anchor-1.json"),serde_json::to_vec(&a1)?)?;fs::write(e.join("anchor-2.json"),serde_json::to_vec(&a2)?)?;
 println!("{}",json!({"status":"PASS","identity":r.identity()?,"receipt_raw":serde_json::to_string(&r)?,"journal_sha256":a::sha(&full),"journal_bytes":full.len(),"exact_publications":2,"read_only_reopens":3,"controls":controls,"recoveries":recoveries,"admission":"HOLD"}));Ok(())
}
