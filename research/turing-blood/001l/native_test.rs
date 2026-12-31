use sensorgraft::turing_blood_coordinator::{self as co,Boundary};
use sensorgraft::turing_blood_registry::Context;
use sha2::{Digest,Sha256};
use std::{path::Path,process::Command};
const RAW:&[u8]=include_bytes!("../research/mfck/turing_blood_fixture.json");
fn seal(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn ctx()->Context{Context{session:"a".repeat(64),module:"8ae319454be4c921a4b526b6ecbf250b03140852cf7ab592fb0b9a170f725397".into(),manifest:"6faf5b027f1a1e9184bb6d4fc4cfd917eefd1fe2adf1b084ad0f35fb04b8bb1d".into()}}
fn suffix()->Vec<u8>{let s=std::str::from_utf8(RAW).unwrap();let a=s.find("{\"ticket\":1").unwrap();let b=s.find("{\"ticket\":2").unwrap();format!("{}{}",&s[..a],&s[b..]).into_bytes()}
fn init(dir:&Path){co::initialize(dir,&dir.join("graph.json"),&ctx()).unwrap();co::publish(dir,&dir.join("graph.json"),&ctx(),RAW,&seal(RAW),|_|{}).unwrap();}
#[test]
fn child_boundary(){let Ok(dir)=std::env::var("TURING_TEST_CRASH_DIR") else{return};let stage=std::env::var("TURING_TEST_CRASH_STAGE").unwrap();let d=Path::new(&dir);let b=suffix();
 co::publish(d,&d.join("graph.json"),&ctx(),&b,&seal(&b),|p|{if format!("{p:?}")==stage{std::process::exit(77)}}).unwrap();panic!("boundary not reached");
}
#[test]
fn process_restart_matrix(){
 for stage in [Boundary::IntentDurable,Boundary::GraphPublished,Boundary::HeadDurable]{
  let t=tempfile::tempdir().unwrap();let d=t.path();init(d);let g=d.join("graph.json");let old=std::fs::read(&g).unwrap();
  let status=Command::new(std::env::current_exe().unwrap()).args(["--exact","child_boundary","--nocapture"]).env("TURING_TEST_CRASH_DIR",d).env("TURING_TEST_CRASH_STAGE",format!("{stage:?}")).status().unwrap();
  assert_eq!(status.code(),Some(77));let interrupted=std::fs::read(&g).unwrap();
  if stage==Boundary::IntentDurable{assert_eq!(interrupted,old)}else{assert_ne!(interrupted,old)}
  if stage==Boundary::HeadDurable{assert!(co::review(d,&g,&ctx()).is_ok())}else{assert!(co::review(d,&g,&ctx()).is_err())}
  let b=suffix();let t=co::publish(d,&g,&ctx(),&b,&seal(&b),|_|{}).unwrap();assert_eq!((t.batches,t.unique,t.elapsed_us),(2,3,182));
  if stage!=Boundary::IntentDurable{assert_eq!(std::fs::read(&g).unwrap(),interrupted)}
  assert_eq!(co::review(d,&g,&ctx()).unwrap(),t);
  println!("process exit + reopen + reconcile: {stage:?} PASS");
 }
}
#[test]
fn fail_closed_controls(){
 let t=tempfile::tempdir().unwrap();let d=t.path();init(d);let g=d.join("graph.json");let old=std::fs::read(&g).unwrap();let b=suffix();
 assert!(co::initialize(d,&g,&ctx()).is_err());
 assert!(co::publish(d,&g,&ctx(),&b,&"0".repeat(64),|_|{}).is_err());
 assert_eq!(std::fs::read(&g).unwrap(),old);
 let t=co::publish(d,&g,&ctx(),&b,&seal(&b),|_|{}).unwrap();let now=std::fs::read(&g).unwrap();let state=std::fs::read(d.join("coordinator.json")).unwrap();
 assert_eq!(co::publish(d,&g,&ctx(),&b,&seal(&b),|_|{}).unwrap(),t);assert_eq!(std::fs::read(&g).unwrap(),now);assert_eq!(std::fs::read(d.join("coordinator.json")).unwrap(),state);
 let stale=d.join("stale.json");std::fs::write(&stale,old).unwrap();assert!(co::review(d,&stale,&ctx()).is_err());
 let wrong=tempfile::tempdir().unwrap();assert!(co::initialize(wrong.path(),&g,&ctx()).is_err());assert!(co::review(wrong.path(),&g,&ctx()).is_err());
}
