use magnitude_strata_knowledge::{turing_strata_graph as g,turing_seismic_history as h,turing_planning_consumer as c,turing_planning_graph as pgraph,turing_inventory_anchor as a};
use sensorgraft::{Database,model::{Namespace,Edge}};
use sensorgraft::journal::JournalRevisionAnchor;
use serde_json::{Value,json};
use std::{fs,path::Path};
fn s(v:&Value,k:&str)->String{v[k].as_str().unwrap().to_owned()}
fn publish(path:&Path,ns:&Namespace)->Result<(),Box<dyn std::error::Error>>{assert!(!path.exists());let mut db=Database::open(path)?;db.create_namespace(g::NS,&ns.representation_id,ns.dimension)?;for n in ns.nodes.values(){db.upsert_node(g::NS,n.clone())?;}for e in ns.edges.values(){db.upsert_edge(g::NS,e.clone())?;}db.save()?;Ok(())}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert_eq!(args.len(),2);let p=Path::new(&args[1]);let ev=p.join("evidence");
 let load=|n:&str,pin:&str|->Result<Value,Box<dyn std::error::Error>>{let b=fs::read(p.join(n))?;assert_eq!(a::sha(&b),pin);Ok(serde_json::from_slice(&b)?)};
 let x=load("inputs/051.json","55b92e827f0509d307d9e4d1819c302e48d56bd792920336016921eefba90676")?;let y=load("inputs/002u.json","50de0500ab1c0465bd6bcbf08cda45e830fb98a8292de5bdec73a0c4d89a319e")?;let z=load("inputs/053.json","6b5160d377fc6a9632a8bd8481a2bb555e063c3cbfbe7051849d69046232961a")?;
 let prior=load("evidence/055-qualification.json","5196b5a8690f0eafa2a796753fa85bfd75d75d6e5a7f4b9f0dd1e72be332e070")?;let review:Value=serde_json::from_str(&s(&prior,"receipt_raw"))?;
 let anchor:JournalRevisionAnchor=serde_json::from_value(load("evidence/anchor-2.json","e3bda276b9672f591373f7681479005d37e7b125dbd59e45c7e57d8234a4ac0e")?)?;
 let bindings:Vec<pgraph::Binding>=serde_json::from_value(load("evidence/bindings.json","456e7b9af970ea2e7613de520eeb5426c5b17982eee6b024c53ac4afdd719437")?)?;
 let seismic=load("evidence/056-qualification.json","65136ff6a353c83b2d485c28cbd82920d14f148277c740c769389e0dadddfd49")?;let strata=load("evidence/057-qualification.json","f53a765c3c3612dd36f375c205363823e3addaa6e2cffcfc1e1aefb4d18e5bb5")?;
 let rp=s(&z,"identity");let ctx=c::Context::open(&s(&x,"receipt_raw"),&s(&x,"identity"),&s(&y,"receipt_raw"),&s(&y,"receipt_id"),&s(&y,"request_raw"),&s(&y,"request_id"),&rp)?;
 let jr=s(&prior,"identity");let graph=s(&review,"graph");let ja=ev.join("planning-a.sgj");let jb=ev.join("planning-b.sgj");let orig=fs::read(&ja)?;assert_eq!(orig,fs::read(&jb)?);
 let evidence=|path|h::Evidence{path,context:&ctx,reconciliation:&rp,bindings:&bindings,graph:&graph,anchor:&anchor,journal_review:&jr};
 let mut pins=vec![];let mut inputs=vec![];
 for(a,b)in strata["rows"].as_array().unwrap().iter().zip(seismic["rows"].as_array().unwrap()){assert_eq!(a["mask"],b["mask"]);pins.push(g::Binding{mask:a["mask"].as_u64().unwrap() as u8,request:s(a,"request_id"),receipt:s(a,"receipt_id"),seismic_request:s(b,"request_id"),seismic_receipt:s(b,"receipt_id")});inputs.push(g::Input{request_raw:s(a,"request_raw"),seismic_raw:s(b,"request_raw"),seismic_receipt_raw:s(b,"receipt_raw")});}
 let(ns,r)=g::project(&evidence(&ja),&pins,&inputs)?;assert_eq!((r.nodes,r.edges),(32,47));for row in strata["rows"].as_array().unwrap(){assert_eq!(ns.nodes[&format!("strata_receipt_{}",row["mask"])].properties["raw"],row["receipt_raw"]);}
 let(ns2,r2)=g::project(&evidence(&jb),&pins,&inputs)?;assert_eq!(r,r2);assert_eq!(ns.nodes,ns2.nodes);assert_eq!(ns.edges,ns2.edges);
 let f=ev.join("strata-a.json");let k=ev.join("strata-b.json");publish(&f,&ns)?;publish(&k,&ns2)?;let bytes=fs::read(&f)?;assert_eq!(bytes,fs::read(&k)?);
 for path in [&f,&k]{let db=Database::open(path)?;assert_eq!(db.state.revision,1);assert_eq!(r,g::review(db.namespace(g::NS)?,&evidence(&ja),&pins,&r.graph)?);}
 let mut controls=vec![];
 let mut bad=pins.clone();bad.swap(0,1);assert!(g::review(&ns,&evidence(&ja),&bad,&r.graph).is_err());controls.push("reordered masks");
 let mut bad=pins.clone();bad[1].receipt=bad[0].receipt.clone();assert!(g::review(&ns,&evidence(&ja),&bad,&r.graph).is_err());controls.push("duplicate receipt");
 assert!(g::review(&ns,&evidence(&ja),&pins[..6],&r.graph).is_err());controls.push("missing subset");
 assert!(g::review(&ns,&evidence(&ja),&pins,&"0".repeat(64)).is_err());controls.push("wrong graph pin");
 let mut bad=pins.clone();bad[0].receipt="0".repeat(64);assert!(g::review(&ns,&evidence(&ja),&bad,&r.graph).is_err());controls.push("wrong receipt pin");
 for name in ["authority flag","strata raw","seismic raw","request raw","binding identity","edge kind","edge endpoint","edge weight","missing edge","extra edge","representation","embedding"]{
  let mut n=ns.clone();
  match name{
   "authority flag"=>{n.nodes.get_mut("root").unwrap().properties.insert("execution_authorized".into(),json!(true));},
   "strata raw"=>{n.nodes.get_mut("strata_receipt_1").unwrap().properties.insert("raw".into(),json!("{}"));},
   "seismic raw"=>{n.nodes.get_mut("seismic_receipt_1").unwrap().properties.insert("raw".into(),json!("{}"));},
   "request raw"=>{n.nodes.get_mut("strata_request_1").unwrap().properties.insert("raw".into(),json!("{}"));},
   "binding identity"=>{n.nodes.get_mut("consumption_0").unwrap().properties.insert("receipt".into(),json!("0".repeat(64)));},
   "edge kind"=>{n.edges.get_mut("selection_1_0").unwrap().kind="OTHER".into();},
   "edge endpoint"=>{n.edges.get_mut("selection_1_0").unwrap().to="consumption_1".into();},
   "edge weight"=>{n.edges.get_mut("selection_1_0").unwrap().weight=0.5;},
   "missing edge"=>{n.edges.remove("selection_1_0");},
   "extra edge"=>{n.edges.insert("extra".into(),Edge{id:"extra".into(),from:"root".into(),to:"consumption_0".into(),kind:"OTHER".into(),weight:1.0});},
   "representation"=>{n.representation_id="Other".into();},
   "embedding"=>{n.nodes.get_mut("root").unwrap().embedding=vec![1.0];},_=>unreachable!()
  }
  let path=ev.join(format!("negative-{}.json",controls.len()));publish(&path,&n)?;let before=fs::read(&path)?;let db=Database::open(&path)?;assert!(g::review(db.namespace(g::NS)?,&evidence(&ja),&pins,&r.graph).is_err(),"{name}");assert_eq!(before,fs::read(&path)?);controls.push(name);
 }
 assert_eq!(bytes,fs::read(&f)?);assert_eq!(bytes,fs::read(&k)?);assert_eq!(orig,fs::read(&ja)?);assert_eq!(orig,fs::read(&jb)?);
 fs::write(ev.join("strata-bindings.json"),serde_json::to_vec(&pins)?)?;
 println!("{}",json!({"status":"PASS","review_raw":serde_json::to_string(&r)?,"identity":r.identity()?,"snapshot_sha256":a::sha(&bytes),"positive_native_reviews":28,"exact_publications":2,"reopens":2,"controls":controls,"admission":"HOLD"}));Ok(())
}
