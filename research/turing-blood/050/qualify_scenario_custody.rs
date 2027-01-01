use magnitude_strata_knowledge::{turing_scenario_checkpoint as c,turing_scenario_custody as s,turing_inventory_anchor as a};
use std::{fs,path::Path,collections::BTreeMap};
fn main()->Result<(),Box<dyn std::error::Error>>{
 let v:Vec<_>=std::env::args().collect();assert_eq!(v.len(),10);let p=Path::new(&v[1]);let root=Path::new(&v[2]);
 let mut accounts=BTreeMap::new();for i in [3,5,6,7]{let b=fs::read(p.join(format!("accounts/{i}/account.jsonl")))?;let k=std::str::from_utf8(b.split(|x|*x==b'\n').next().unwrap())?.to_owned();assert!(accounts.insert(k,b).is_none());}
 let evidence=c::prepare(&fs::read(p.join("scenario-history.json"))?,"8b3b074699bfee75a22d44a338e392f5047fedc0c22efa95ab45b52746ff33d3",&fs::read(p.join("final-registry.json"))?,"0f8a4a12f8d3cbdaf56afd201a020b2b71f0adcf2a85770de8e31f05224eb37a",&accounts)?;
 let chain:Vec<c::Signed>=serde_json::from_slice(&fs::read(p.join("checkpoint-chain.json"))?)?;let key=a::unhex(&fs::read_to_string(p.join("public.hex"))?,32)?;
 let verified=s::VerifiedChain::new(&evidence,&chain,&key,&v[3],&v[4],v[5].parse()?)?;
 let rev=v[7].parse()?;let prior=&v[8];let next=&v[9];
 match v[6].as_str(){
 "inspect"=>println!("{}",serde_json::to_string(&s::inspect(root,&verified,prior)?)?),
 "prepare"|"exit-stage"=>{let n=s::prepare(root,&verified,rev,prior,next)?;if v[6]=="exit-stage"{std::process::exit(77)}println!("{}",serde_json::to_string(&n)?);}
 "publish"|"exit-publish"=>{let n=s::publish(root,&verified,rev,prior,next)?;if v[6]=="exit-publish"{std::process::exit(78)}println!("{}",serde_json::to_string(&n)?);}
 _=>return Err("operation".into())
 };Ok(())
}
