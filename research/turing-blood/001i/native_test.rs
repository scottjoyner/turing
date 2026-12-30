use sensorgraft::{Database,turing_blood_observation::{self as t,Summary}};
use sha2::{Digest,Sha256};
const RAW:&[u8]=include_bytes!("../research/mfck/turing_blood_fixture.json");
const PIN:&str="bfc2f35e264130762ad7f89faf8ce6f89883e77d9085da0aade3aee8023eed17";
const MODULE:&str="8ae319454be4c921a4b526b6ecbf250b03140852cf7ab592fb0b9a170f725397";
const MANIFEST:&str="6faf5b027f1a1e9184bb6d4fc4cfd917eefd1fe2adf1b084ad0f35fb04b8bb1d";
fn seal(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn mutate(from:&str,to:&str)->Vec<u8>{let s=std::str::from_utf8(RAW).unwrap();assert!(s.contains(from));s.replacen(from,to,1).into_bytes()}
#[test]
fn native_persist_reopen_replay(){
 let (name,ns,s)=t::project(RAW,PIN,MODULE,MANIFEST).unwrap();assert_eq!(s,Summary{committed:3,aborted:0,elapsed_us:182,dropped:0});assert_eq!((ns.nodes.len(),ns.edges.len()),(6,9));
 let tmp=tempfile::tempdir().unwrap();let path=tmp.path().join("graph.json");assert!(t::ingest(&path,RAW,PIN,MODULE,MANIFEST).unwrap().0);
 let bytes=std::fs::read(&path).unwrap();
 let mut reopened=Database::open(&path).unwrap();assert_eq!(t::review(&reopened,PIN,MODULE,MANIFEST).unwrap(),s);assert!(!t::ingest(&path,RAW,PIN,MODULE,MANIFEST).unwrap().0);assert_eq!(std::fs::read(&path).unwrap(),bytes);
 reopened.state.namespaces.get_mut(&name).unwrap().edges.clear();assert!(t::review(&reopened,PIN,MODULE,MANIFEST).is_err());let corrupt=tmp.path().join("corrupt.json");std::fs::write(&corrupt,serde_json::to_vec(&reopened.state).unwrap()).unwrap();assert!(t::ingest(&corrupt,RAW,PIN,MODULE,MANIFEST).is_err());assert_eq!(std::fs::read(&path).unwrap(),bytes);
 println!("native reopen + exact replay: 6 nodes, 9 edges, revision preserved");
}
#[test]
fn invalid_controls(){
 let z="0".repeat(64);assert!(t::project(RAW,&z,MODULE,MANIFEST).is_err());assert!(t::project(RAW,PIN,&z,MANIFEST).is_err());assert!(t::project(RAW,PIN,MODULE,&z).is_err());
 let cases=[
 ("\"authority\":\"advisory\"","\"authority\":\"authoritative\""),
 ("\"ticket\":2","\"ticket\":1"),
 ("\"baseRevision\":1","\"baseRevision\":0"),
 ("\"committedRevision\":1","\"committedRevision\":99"),
 ("\"outcome\":\"committed\"","\"outcome\":\"aborted\""),
 ("\"candidateIds\":[\"a\"]","\"candidateIds\":[\"wrong\"]"),
 ("\"moduleDigest\":\"","\"moduleDigest\":null,\"extra\":\""),
 ("\"maxPartitions\":1","\"maxPartitions\":0"),
 ("\"x\":0","\"x\":9"),
 ("\"elapsedUs\":84","\"elapsedUs\":-1"),
 ("\"dropped\":0","\"dropped\":0,\"dropped\":0"),
 ("\"manifestVersion\":2","\"manifestVersion\":1"),
 ("\"comparison\":\"match\"","\"comparison\":\"error\""),
 ];
 for (a,b) in cases{let v=mutate(a,b);assert!(t::project(&v,&seal(&v),MODULE,MANIFEST).is_err(),"{a}");}
 let mut v=RAW.to_vec();v.push(b' ');assert!(t::project(&v,&seal(&v),MODULE,MANIFEST).is_err());
 println!("17 negative controls refused (including independently pinned context and resealed mutations)");
}
#[test]
fn abort_and_distinct_batch(){
 let v=mutate("\"outcome\":\"committed\",\"committedRevision\":1","\"outcome\":\"aborted\",\"committedRevision\":null");let p=seal(&v);let (_,_,s)=t::project(&v,&p,MODULE,MANIFEST).unwrap();assert_eq!((s.committed,s.aborted),(2,1));
 let tmp=tempfile::tempdir().unwrap();let path=tmp.path().join("graph.json");assert!(t::ingest(&path,RAW,PIN,MODULE,MANIFEST).unwrap().0);assert!(t::ingest(&path,&v,&p,MODULE,MANIFEST).unwrap().0);
 let db=Database::open(&path).unwrap();assert_eq!(db.state.namespaces.len(),2);assert_eq!(t::review(&db,&p,MODULE,MANIFEST).unwrap(),s);assert!(!t::ingest(&path,&v,&p,MODULE,MANIFEST).unwrap().0);
}
#[test]
fn independent_js_graph_parity(){
 let j:serde_json::Value=serde_json::from_str(include_str!("../research/mfck/turing_blood_graph.json")).unwrap();let (_,ns,s)=t::project(RAW,PIN,MODULE,MANIFEST).unwrap();
 let actual:std::collections::BTreeSet<_>=ns.nodes.keys().cloned().collect();let expected:std::collections::BTreeSet<_>=j["nodes"].as_array().unwrap().iter().map(|v|v["id"].as_str().unwrap().to_string()).collect();assert_eq!(actual,expected);
 let actual:std::collections::BTreeSet<_>=ns.edges.values().map(|e|(e.from.clone(),e.to.clone(),e.kind.to_lowercase().replace('_',"-"))).collect();let expected:std::collections::BTreeSet<_>=j["edges"].as_array().unwrap().iter().map(|v|(v["from"].as_str().unwrap().to_string(),v["to"].as_str().unwrap().to_string(),v["kind"].as_str().unwrap().to_string())).collect();assert_eq!(actual,expected);
 for n in j["nodes"].as_array().unwrap(){if n["kind"]=="shadow-observation"{assert_eq!(ns.nodes[n["id"].as_str().unwrap()].properties["record"],n["record"]);}}
 assert_eq!(j["metrics"]["observedElapsedUs"],s.elapsed_us);assert_eq!(j["safe_to_skip"],serde_json::json!([]));println!("independent JS projection parity: 6 node IDs, 9 edge triples, 3 records");
}
