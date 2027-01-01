use magnitude_strata_knowledge::{turing_inventory_anchor as a,turing_anchor_custody as c,turing_review_inventory::Evidence};
use std::{fs,path::Path};
fn main()->Result<(),Box<dyn std::error::Error>>{
 let v:Vec<_>=std::env::args().collect();let op=v.get(1).ok_or("operation")?.as_str();
 if op=="inspect"{assert_eq!(v.len(),4);println!("{}",serde_json::to_string(&c::inspect(Path::new(&v[2]),&v[3])?)?);return Ok(())}
 assert_eq!(v.len(),14);let root=Path::new(&v[2]);let p=Path::new(&v[3]);
 let e=Evidence::new(&fs::read(p.join("bundle.json"))?,&fs::read(p.join("result.json"))?,&v[4],&v[5])?;
 let chain:Vec<a::Anchor>=serde_json::from_slice(&a::read_bound(Path::new(&v[7]),131072)?)?;
 let key=a::unhex(&fs::read_to_string(&v[8])?,32)?;
 let candidate=c::Candidate{evidence:&e,ledger:Path::new(&v[6]),chain:&chain,public:&key,key_pin:&v[9],anchor_pin:&v[10],now:v[11].parse()?};
 let s=match op{"prepare"|"exit-stage"=>c::prepare(root,&candidate,&v[12],&v[13])?,"publish"|"exit-publish"=>c::publish(root,&candidate,&v[12],&v[13])?,_=>return Err("unknown operation".into())};
 if op=="exit-stage"{std::process::exit(77)}if op=="exit-publish"{std::process::exit(78)}
 println!("{}",serde_json::to_string(&s)?);Ok(())
}
