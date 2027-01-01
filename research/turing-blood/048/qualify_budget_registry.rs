use magnitude_strata_knowledge::{turing_inventory_anchor as a,turing_review_inventory::Evidence,turing_reservation_review as r,turing_reservation_lifecycle::registry as l};
use std::{fs,path::Path};
use serde::Deserialize;
#[derive(Deserialize)]
struct Case{budget:r::Signed<r::Budget>,grants:Vec<r::Signed<r::Grant>>}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let v:Vec<_>=std::env::args().collect();assert_eq!(v.len(),8);
 let p=Path::new(&v[1]);let root=Path::new(&v[2]);let now=fs::read_to_string(p.join("fixture-clock.txt"))?.trim().parse()?;
 let e=Evidence::new(&fs::read(p.join("bundle.json"))?,&fs::read(p.join("result.json"))?,&v[3],&v[4])?;
 let b=fs::read(p.join("signed-review.json"))?;assert_eq!(a::sha(&b),v[5]);let q:serde_json::Value=serde_json::from_slice(&b)?;
 let chain:Vec<a::Anchor>=serde_json::from_slice(&fs::read(p.join("anchor-fixture/chain.json"))?)?;
 let key=a::unhex(&fs::read_to_string(p.join("anchor-fixture/public.hex"))?,32)?;let kp=fs::read_to_string(p.join("anchor-fixture/key-pin.txt"))?;let ap=fs::read_to_string(p.join("anchor-fixture/anchor-pin.txt"))?;
 let ctx=r::Context::open(&e,&p.join("ledger/inventory.jsonl"),&p.join("custody"),&chain,&key,&kp,&ap,"602bdc74c60ccf6a2b124f1dfe566e0782f25000783b5c46c754e731c73176d0",now)?;
 let mut cases=vec![];
 for idx in [3,5,6,7]{let case:Case=serde_json::from_value(q["scenarios"].get(idx).ok_or("case")?.clone())?;cases.push((case.budget,case.grants));}
 if v[6]=="duplicate"{cases.push(cases[0].clone());}else{assert_eq!(v[6],"registry");}
 let ck=a::unhex(q["capacity_public"].as_str().ok_or("key")?,32)?;let ak=a::unhex(q["approval_public"].as_str().ok_or("key")?,32)?;
 let validated=l::Registry::new(&ctx,&cases,&ck,q["capacity_pin"].as_str().ok_or("pin")?,&ak,q["approval_pin"].as_str().ok_or("pin")?,[3221225472,768,2])?;
 let op=&v[7];if op=="init"{println!("{}",serde_json::to_string(&l::initialize_registry(root,&validated)?)?)}else if let Some(pin)=op.strip_prefix("inspect:"){println!("{}",serde_json::to_string(&l::inspect_registry(root,&validated,pin)?)?)}else if let Some(input)=op.strip_prefix("mutate:"){let (pin,event)=input.split_once(':').ok_or("pin/event")?;let event:l::RegistryEvent=serde_json::from_str(event)?;println!("{}",serde_json::to_string(&l::mutate_registry(root,&validated,pin,&event)?)?)}else{return Err("operation".into())}Ok(())
}
