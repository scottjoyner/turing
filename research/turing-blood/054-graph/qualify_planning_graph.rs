use magnitude_strata_knowledge::{turing_planning_graph as g,turing_planning_consumer as c,turing_inventory_anchor as a};
use sensorgraft::{Database,model::{Namespace,Node,Edge}};
use serde_json::{Value,json};
use std::{fs,path::Path,collections::{BTreeMap,BTreeSet}};
fn s(v:&Value,k:&str)->String{v[k].as_str().unwrap().to_owned()}
fn publish(path:&Path,ns:&Namespace)->Result<(),Box<dyn std::error::Error>>{
 assert!(!path.exists());let mut db=Database::open(path)?;db.create_namespace(g::NS,&ns.representation_id,ns.dimension)?;
 for n in ns.nodes.values(){db.upsert_node(g::NS,n.clone())?;}for e in ns.edges.values(){db.upsert_edge(g::NS,e.clone())?;}db.save()?;Ok(())
}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert_eq!(args.len(),2);let p=Path::new(&args[1]);
 let load=|n:&str,pin:&str|->Result<Value,Box<dyn std::error::Error>>{let b=fs::read(p.join(n))?;assert_eq!(a::sha(&b),pin);Ok(serde_json::from_slice(&b)?)};
 let x=load("inputs/051.json","55b92e827f0509d307d9e4d1819c302e48d56bd792920336016921eefba90676")?;
 let y=load("inputs/002u.json","50de0500ab1c0465bd6bcbf08cda45e830fb98a8292de5bdec73a0c4d89a319e")?;
 let z=load("inputs/053.json","6b5160d377fc6a9632a8bd8481a2bb555e063c3cbfbe7051849d69046232961a")?;
 let v=load("inputs/002v.json","6542110fb27e151305dce4c99e03099627150b2f857f0dded9186a08044b82fe")?;
 let old=fs::read(p.join("expected-002w.json"))?;assert_eq!(old,fs::read(p.join("evidence/reproduced-002w.json"))?);
 let w:Value=serde_json::from_slice(&old)?;let rp=s(&z,"identity");let ctx=c::Context::open(&s(&x,"receipt_raw"),&s(&x,"identity"),&s(&y,"receipt_raw"),&s(&y,"receipt_id"),&s(&y,"request_raw"),&s(&y,"request_id"),&rp)?;
 let mut pins=vec![];let mut inputs=vec![];
 for (r,o) in v["rows"].as_array().unwrap().iter().zip(w["rows"].as_array().unwrap()){
  pins.push(g::Binding{request:s(r,"request_id"),report:s(r,"report_id"),receipt:s(o,"identity")});
  inputs.push(g::Input{request_raw:s(r,"request_raw"),report_raw:s(r,"report_raw")});
 }
 let (ns,review)=g::project(&ctx,&rp,&pins,&inputs)?;
 for (i,o) in w["rows"].as_array().unwrap().iter().enumerate(){assert_eq!(ns.nodes[&format!("receipt_{i}")].properties["raw"],o["raw"]);}
 let ev=p.join("evidence");let f=ev.join("graph-a.json");let h=ev.join("graph-b.json");publish(&f,&ns)?;publish(&h,&ns)?;
 let raw=fs::read(&f)?;assert_eq!(raw,fs::read(&h)?);let graph_pin=review.graph.clone();let mut controls=vec![];
 for file in [&f,&h]{let db=Database::open(file)?;assert_eq!(db.state.revision,1);assert_eq!(review,g::review(&db,&ctx,&rp,&pins,&graph_pin)?);}
 assert_eq!(raw,fs::read(&f)?);
 let db=Database::open(&f)?;let bad="0".repeat(64);
 assert!(g::review(&db,&ctx,&rp,&pins,&bad).is_err());controls.push("wrong graph pin");
 assert!(g::review(&db,&ctx,&bad,&pins,&graph_pin).is_err());controls.push("wrong reconciliation pin");
 for k in 0..3{let mut t=pins.clone();t[k].receipt=bad.clone();assert!(g::review(&db,&ctx,&rp,&t,&graph_pin).is_err());controls.push(["receipt pin 0","receipt pin 1","receipt pin 2"][k]);}
 let mut dup=pins.clone();dup[1]=dup[0].clone();assert!(g::review(&db,&ctx,&rp,&dup,&graph_pin).is_err());controls.push("duplicate binding");
 assert!(g::review(&db,&ctx,&rp,&pins[..2],&graph_pin).is_err());controls.push("missing binding");
 let mut reorder=pins.clone();reorder.swap(0,1);assert!(g::review(&db,&ctx,&rp,&reorder,&graph_pin).is_err());controls.push("reordered bindings");
 // Each mutation is saved to its own disposable database and then reopened.
 for name in ["root authority","receipt authority","raw report","raw request","raw receipt","wrong identity","missing edge","wrong edge kind","wrong edge endpoint","wrong edge weight","extra edge","extra node","wrong label","wrong embedding","wrong representation"]{
  let mut n=ns.clone();
  match name{
   "root authority"=>{n.nodes.get_mut("root").unwrap().properties.insert("execution_authorized".into(),json!(true));},
   "receipt authority"=>{n.nodes.get_mut("receipt_0").unwrap().properties.insert("dispatch_created".into(),json!(true));},
   "raw report"=>{n.nodes.get_mut("report_0").unwrap().properties.insert("raw".into(),json!("{}"));},
   "raw request"=>{n.nodes.get_mut("request_0").unwrap().properties.insert("raw".into(),json!("{}"));},
   "raw receipt"=>{n.nodes.get_mut("receipt_0").unwrap().properties.insert("raw".into(),json!("{}"));},
   "wrong identity"=>{n.nodes.get_mut("report_0").unwrap().properties.insert("identity".into(),json!(bad));},
   "missing edge"=>{n.edges.remove("binding_0");},
   "wrong edge kind"=>{n.edges.get_mut("binding_0").unwrap().kind="OTHER".into();},
   "wrong edge endpoint"=>{n.edges.get_mut("binding_0").unwrap().to="request_1".into();},
   "wrong edge weight"=>{n.edges.get_mut("binding_0").unwrap().weight=0.5;},
   "extra edge"=>{n.edges.insert("extra".into(),Edge{id:"extra".into(),from:"root".into(),to:"report_0".into(),kind:"OTHER".into(),weight:1.0});},
   "extra node"=>{n.nodes.insert("extra".into(),Node{id:"extra".into(),labels:BTreeSet::from(["Other".into()]),properties:BTreeMap::new(),embedding:vec![0.0]});},
   "wrong label"=>{n.nodes.get_mut("root").unwrap().labels=BTreeSet::from(["Other".into()]);},
   "wrong embedding"=>{n.nodes.get_mut("root").unwrap().embedding=vec![1.0];},
   "wrong representation"=>{n.representation_id="Other".into();},
   _=>unreachable!()
  }
  let path=ev.join(format!("negative-{}.json",controls.len()));publish(&path,&n)?;let d=Database::open(&path)?;let before=fs::read(&path)?;assert!(g::review(&d,&ctx,&rp,&pins,&graph_pin).is_err(),"{name}");assert_eq!(before,fs::read(&path)?);controls.push(name);
 }
 assert_eq!(raw,fs::read(&f)?);assert_eq!(raw,fs::read(&h)?);
 fs::write(ev.join("bindings.json"),serde_json::to_vec(&pins)?)?;
 println!("{}",json!({"status":"PASS","review_raw":serde_json::to_string(&review)?,"identity":review.identity()?,"snapshot_sha256":a::sha(&raw),"reopens":2,"controls":controls,"admission":"HOLD"}));Ok(())
}
