use sensorgraft::{Database,turing_blood_observation as obs,turing_blood_registry::{self as reg,Context},turing_blood_coordinator as co};
use sha2::{Digest,Sha256};
const RAW:&[u8]=include_bytes!("../research/mfck/prepared_blood_payload.json");
const PIN:&str="945fe592ffda9c077541d211017a94af6e90761e3de3e9100edc54e765b47f57";
const MODULE:&str="8ae319454be4c921a4b526b6ecbf250b03140852cf7ab592fb0b9a170f725397";
const MANIFEST:&str="6faf5b027f1a1e9184bb6d4fc4cfd917eefd1fe2adf1b084ad0f35fb04b8bb1d";
#[test]
fn actual_prepared_receipt_native_pipeline(){
 assert_eq!(format!("{:x}",Sha256::digest(RAW)),PIN);
 let (_,ns,s)=obs::project(RAW,PIN,MODULE,MANIFEST).unwrap();assert_eq!((s.committed,s.aborted,s.elapsed_us),(3,0,436));
 let js:serde_json::Value=serde_json::from_str(include_str!("../research/mfck/prepared_blood_graph.json")).unwrap();
 let ids:std::collections::BTreeSet<_>=js["nodes"].as_array().unwrap().iter().map(|v|v["id"].as_str().unwrap().to_string()).collect();assert_eq!(ns.nodes.keys().cloned().collect::<std::collections::BTreeSet<_>>(),ids);
 let edges:std::collections::BTreeSet<_>=js["edges"].as_array().unwrap().iter().map(|v|(v["from"].as_str().unwrap().to_string(),v["to"].as_str().unwrap().to_string(),v["kind"].as_str().unwrap().to_string())).collect();assert_eq!(ns.edges.values().map(|e|(e.from.clone(),e.to.clone(),e.kind.to_lowercase().replace('_',"-"))).collect::<std::collections::BTreeSet<_>>(),edges);
 for n in js["nodes"].as_array().unwrap(){if n["kind"]=="shadow-observation"{assert_eq!(ns.nodes[n["id"].as_str().unwrap()].properties["record"],n["record"]);}}
 let d=tempfile::tempdir().unwrap();let p=d.path().join("graph.json");let c=Context{session:"b".repeat(64),module:MODULE.into(),manifest:MANIFEST.into()};let ctx=c.identity().unwrap();
 co::initialize(d.path(),&p,&c).unwrap();let t=co::publish(d.path(),&p,&c,RAW,PIN,|_|{}).unwrap();assert_eq!((t.unique,t.committed,t.elapsed_us),(3,3,436));let saved=std::fs::read(&p).unwrap();assert_eq!(co::review(d.path(),&p,&c).unwrap(),t);
 let head=reg::inventory_head(&ctx,&[PIN.into()]).unwrap();assert_eq!(reg::review_anchored(&Database::open(&p).unwrap(),&c,&ctx,&head).unwrap(),t);
 assert_eq!(co::publish(d.path(),&p,&c,RAW,PIN,|_|{}).unwrap(),t);assert_eq!(std::fs::read(&p).unwrap(),saved);
 assert!(obs::project(RAW,PIN,&"0".repeat(64),MANIFEST).is_err());assert!(obs::project(RAW,PIN,MODULE,&"0".repeat(64)).is_err());assert!(obs::project(RAW,&"0".repeat(64),MODULE,MANIFEST).is_err());
 println!("Prepared execution -> JS graph -> Rust parity -> anchored native registry -> coordinator replay: 3 records, 6 nodes, 9 edges, 436 us once");
}
