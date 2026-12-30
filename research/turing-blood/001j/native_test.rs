use sensorgraft::{Database,turing_blood_registry::{self as r,Context}};
use sha2::{Sha256,Digest};
const RAW:&[u8]=include_bytes!("../research/mfck/turing_blood_fixture.json");
fn seal(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn ctx(s:&str)->Context{Context{session:s.repeat(64),module:"8ae319454be4c921a4b526b6ecbf250b03140852cf7ab592fb0b9a170f725397".into(),manifest:"6faf5b027f1a1e9184bb6d4fc4cfd917eefd1fe2adf1b084ad0f35fb04b8bb1d".into()}}
fn suffix()->Vec<u8>{
 let s=std::str::from_utf8(RAW).unwrap();let a=s.find("{\"ticket\":1").unwrap();let b=s.find("{\"ticket\":2").unwrap();
 format!("{}{}",&s[..a],&s[b..]).into_bytes()
}
#[test]
fn overlap_replay_and_cost(){
 let d=tempfile::tempdir().unwrap();let p=d.path().join("g.json");let c=ctx("a");let pin=c.identity().unwrap();
 let b=suffix();let first=r::ingest(&p,&c,&pin,&b,&seal(&b)).unwrap();assert_eq!(first.1.unique,2);
 let (_,t)=r::ingest(&p,&c,&pin,RAW,&seal(RAW)).unwrap();assert_eq!((t.batches,t.unique,t.committed,t.elapsed_us),(2,3,3,182));
 let saved=std::fs::read(&p).unwrap();assert!(!r::ingest(&p,&c,&pin,&b,&seal(&b)).unwrap().0);assert_eq!(std::fs::read(&p).unwrap(),saved);
 assert_eq!(r::review(&Database::open(&p).unwrap(),&c,&pin).unwrap(),t);
 println!("two overlapping batches: five records -> three unique; 182 us once");
}
#[test]
fn conflict_and_context_refusal(){
 let d=tempfile::tempdir().unwrap();let p=d.path().join("g.json");let c=ctx("a");let pin=c.identity().unwrap();
 r::ingest(&p,&c,&pin,RAW,&seal(RAW)).unwrap();let saved=std::fs::read(&p).unwrap();
 let altered=std::str::from_utf8(RAW).unwrap().replacen("\"elapsedUs\":84","\"elapsedUs\":85",1);assert_ne!(altered.as_bytes(),RAW);
 assert!(r::ingest(&p,&c,&pin,altered.as_bytes(),&seal(altered.as_bytes())).is_err());
 assert!(r::ingest(&p,&ctx("b"),&pin,RAW,&seal(RAW)).is_err());
 assert!(r::ingest(&p,&c,&pin,RAW,&"0".repeat(64)).is_err());
 assert_eq!(std::fs::read(&p).unwrap(),saved);
 let other=ctx("b");let (_,t)=r::ingest(&p,&other,&other.identity().unwrap(),RAW,&seal(RAW)).unwrap();assert_eq!(t.unique,3);
 assert_eq!(Database::open(&p).unwrap().state.namespaces.len(),2);
}
#[test]
fn changed_graph_refused(){
 let d=tempfile::tempdir().unwrap();let p=d.path().join("g.json");let c=ctx("a");let pin=c.identity().unwrap();
 r::ingest(&p,&c,&pin,RAW,&seal(RAW)).unwrap();let mut db=Database::open(&p).unwrap();
 db.state.namespaces.get_mut(&format!("turing_registry_{pin}")).unwrap().edges.clear();
 assert!(r::review(&db,&c,&pin).is_err());db.save().unwrap();let saved=std::fs::read(&p).unwrap();
 assert!(r::ingest(&p,&c,&pin,RAW,&seal(RAW)).is_err());assert_eq!(std::fs::read(&p).unwrap(),saved);
}
#[test]
fn order_independence_and_bounded_capacity(){
 let d=tempfile::tempdir().unwrap();let p=d.path().join("a.json");let q=d.path().join("b.json");let c=ctx("a");let pin=c.identity().unwrap();let b=suffix();
 for raw in [RAW,b.as_slice()]{r::ingest(&p,&c,&pin,raw,&seal(raw)).unwrap();}for raw in [b.as_slice(),RAW]{r::ingest(&q,&c,&pin,raw,&seal(raw)).unwrap();}
 let a=Database::open(&p).unwrap();let z=Database::open(&q).unwrap();let n=format!("turing_registry_{pin}");assert_eq!(a.namespace(&n).unwrap().nodes,z.namespace(&n).unwrap().nodes);assert_eq!(a.namespace(&n).unwrap().edges,z.namespace(&n).unwrap().edges);
 let cap=d.path().join("cap.json");for i in 0..64{let raw=format!("{{\"schema\":\"turing.shadow-observations.v1\",\"authority\":\"advisory\",\"dropped\":{i},\"records\":[]}}");r::ingest(&cap,&c,&pin,raw.as_bytes(),&seal(raw.as_bytes())).unwrap();}
 let saved=std::fs::read(&cap).unwrap();assert!(r::ingest(&cap,&c,&pin,RAW,&seal(RAW)).is_err());assert_eq!(std::fs::read(&cap).unwrap(),saved);assert_eq!(r::review(&Database::open(&cap).unwrap(),&c,&pin).unwrap().batches,64);
}
