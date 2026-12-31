use sensorgraft::{Database,turing_blood_registry::{self as r,Context,Publication}};
use sha2::{Digest,Sha256};
const RAW:&[u8]=include_bytes!("../research/mfck/turing_blood_fixture.json");
fn seal(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn ctx()->Context{Context{session:"a".repeat(64),module:"8ae319454be4c921a4b526b6ecbf250b03140852cf7ab592fb0b9a170f725397".into(),manifest:"6faf5b027f1a1e9184bb6d4fc4cfd917eefd1fe2adf1b084ad0f35fb04b8bb1d".into()}}
fn suffix()->Vec<u8>{let s=std::str::from_utf8(RAW).unwrap();let a=s.find("{\"ticket\":1").unwrap();let b=s.find("{\"ticket\":2").unwrap();format!("{}{}",&s[..a],&s[b..]).into_bytes()}
fn heads(pin:&str)->(String,String,String){let a=seal(RAW);let b=seal(&suffix());(r::inventory_head(pin,&[]).unwrap(),r::inventory_head(pin,&[a.clone()]).unwrap(),r::inventory_head(pin,&[a,b]).unwrap())}
#[test]
fn anchored_transition_retry_and_rollback(){let d=tempfile::tempdir().unwrap();let p=d.path().join("g.json");let c=ctx();let pin=c.identity().unwrap();let(h0,h1,h2)=heads(&pin);let b=suffix();let bp=seal(&b);let ap=seal(RAW);
 assert_eq!(r::review_anchored(&Database::open(&p).unwrap(),&c,&pin,&h0).unwrap().unique,0);
 assert_eq!(r::ingest_anchored(&p,&c,&pin,RAW,&ap,&h0,&h1).unwrap().0,Publication::Applied);let old=std::fs::read(&p).unwrap();
 let (out,t)=r::ingest_anchored(&p,&c,&pin,&b,&bp,&h1,&h2).unwrap();assert_eq!(out,Publication::Applied);assert_eq!((t.batches,t.unique,t.elapsed_us),(2,3,182));let latest=std::fs::read(&p).unwrap();
 assert_eq!(r::ingest_anchored(&p,&c,&pin,&b,&bp,&h1,&h2).unwrap().0,Publication::AlreadyPublished);assert_eq!(r::ingest_anchored(&p,&c,&pin,&b,&bp,&h2,&h2).unwrap().0,Publication::Unchanged);assert_eq!(std::fs::read(&p).unwrap(),latest);
 assert_eq!(r::review_anchored(&Database::open(&p).unwrap(),&c,&pin,&h2).unwrap(),t);
 let stale=d.path().join("old.json");std::fs::write(&stale,&old).unwrap();assert!(r::review(&Database::open(&stale).unwrap(),&c,&pin).is_ok());assert!(r::review_anchored(&Database::open(&stale).unwrap(),&c,&pin,&h2).is_err());assert!(r::ingest_anchored(&stale,&c,&pin,&b,&bp,&h2,&h2).is_err());assert_eq!(std::fs::read(&stale).unwrap(),old);
 println!("coherent rollback refused; deduplicated total 182 us; exact retry byte-identical");}
#[test]
fn transition_negative_controls(){let d=tempfile::tempdir().unwrap();let p=d.path().join("g.json");let c=ctx();let pin=c.identity().unwrap();let(h0,h1,h2)=heads(&pin);let ap=seal(RAW);let b=suffix();let bp=seal(&b);let z="0".repeat(64);
 assert!(r::ingest_anchored(&p,&c,&pin,RAW,&ap,&h0,&h2).is_err());assert!(!p.exists());
 r::ingest_anchored(&p,&c,&pin,RAW,&ap,&h0,&h1).unwrap();let saved=std::fs::read(&p).unwrap();
 assert!(r::ingest_anchored(&p,&c,&pin,&b,&bp,&h0,&h2).is_err());assert!(r::ingest_anchored(&p,&c,&pin,&b,&bp,&h1,&h1).is_err());assert!(r::ingest_anchored(&p,&c,&pin,RAW,&ap,&z,&h1).is_err());assert!(r::ingest_anchored(&p,&c,&pin,&b,&bp,&h1,&z).is_err());assert!(r::ingest_anchored(&p,&c,&pin,&b,&z,&h1,&h2).is_err());assert_eq!(std::fs::read(&p).unwrap(),saved);
 assert!(r::inventory_head(&pin,&[ap.clone(),ap]).is_err());assert!(r::inventory_head(&pin,&["bad".into()]).is_err());println!("8 transition/inventory negative controls refused");}
#[test]
fn independent_inventory_vectors(){let c=ctx();let pin=c.identity().unwrap();let a=seal(RAW);let b=seal(&suffix());let(h0,h1,h2)=heads(&pin);assert_eq!(r::inventory_head(&pin,&[b.clone(),a.clone()]).unwrap(),h2);println!("PIN={pin}\nA={a}\nB={b}\nH0={h0}\nH1={h1}\nH2={h2}");}
