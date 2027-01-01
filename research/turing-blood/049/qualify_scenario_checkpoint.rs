use magnitude_strata_knowledge::{turing_scenario_checkpoint as c,turing_inventory_anchor as a,turing_reservation_review as d};
use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair}};
use std::{fs,path::Path,collections::BTreeMap};
fn sign(k:&Ed25519KeyPair,b:c::Body)->c::Signed{let signature=a::hex(k.sign(&d::message(c::DOMAIN,&b).unwrap()).as_ref());c::Signed{body:b,signature}}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert_eq!(args.len(),4);let p=Path::new(&args[1]);let raw=fs::read(p.join("scenario-history.json"))?;let final_raw=fs::read(p.join("final-registry.json"))?;
 let mut accounts=BTreeMap::new();for i in [3,5,6,7]{let b=fs::read(p.join(format!("accounts/{i}/account.jsonl")))?;let k=std::str::from_utf8(b.split(|x|*x==b'\n').next().unwrap())?.to_owned();assert!(accounts.insert(k,b).is_none());}
 let v=c::prepare(&raw,&args[2],&final_raw,&args[3],&accounts)?;
 let key=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).map_err(|_|"fixture key")?;let k=Ed25519KeyPair::from_pkcs8(key.as_ref()).map_err(|_|"fixture parse")?;let public=k.public_key().as_ref();let kp=a::sha(public);let now=1798826000u64;let mut chain=vec![];let mut prev="0".repeat(64);
 for i in 0..v.heads.len(){let b=c::Body{schema:c::DOMAIN.into(),scope:v.scope.clone(),history_pin:v.history_pin.clone(),revision:i as u64,state:v.heads[i].clone(),prefixes:v.prefixes[i].clone(),previous:prev,issued:now-37+i as u64,alternative_scenarios:true,fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()};let s=sign(&k,b);prev=c::identity(&s)?;chain.push(s);}
 assert_eq!(c::verify(&v,&chain,public,&kp,&prev,now)?,prev);
 let mut controls=vec![];
 for (label,j) in [("wrong scope",0),("wrong state",1),("wrong prefix set",2),("wrong predecessor",3),("reservation escalation",4),("execution escalation",5),("shared pool escalation",6),("wrong history",7)]{
  let mut bad=chain.clone();let mut b=bad[37].body.clone();match j{0=>b.scope="0".repeat(64),1=>b.state="0".repeat(64),2=>b.prefixes="0".repeat(64),3=>b.previous="0".repeat(64),4=>b.capacity_reserved=true,5=>b.execution_authorized=true,6=>b.alternative_scenarios=false,_=>b.history_pin="0".repeat(64)}
  bad[37]=sign(&k,b);let pin=c::identity(&bad[37])?;assert!(c::verify(&v,&bad,public,&kp,&pin,now).is_err());controls.push(label);
 }
 assert!(c::verify(&v,&chain[..37],public,&kp,&prev,now).is_err());controls.push("truncation");
 assert!(c::verify(&v,&chain,public,&kp,&prev,now+301).is_err());controls.push("stale");
 assert!(c::verify(&v,&chain,public,&kp,&prev,now-1).is_err());controls.push("future");
 assert!(c::verify(&v,&chain,public,&"0".repeat(64),&prev,now).is_err());controls.push("wrong key");
 assert!(c::verify(&v,&chain,public,&kp,&"0".repeat(64),now).is_err());controls.push("wrong final anchor");
 let mut bad=chain.clone();bad[10].signature="0".repeat(128);assert!(c::verify(&v,&bad,public,&kp,&prev,now).is_err());controls.push("signature mutation");
 assert!(c::prepare(&raw,&"0".repeat(64),&final_raw,&args[3],&accounts).is_err());controls.push("history pin");
 assert!(c::prepare(&raw,&args[2],&final_raw,&"0".repeat(64),&accounts).is_err());controls.push("final pin");
 let mut changed=accounts.clone();changed.values_mut().next().unwrap()[0]^=1;assert!(c::prepare(&raw,&args[2],&final_raw,&args[3],&changed).is_err());controls.push("account prefix mutation");
 fs::write(p.join("checkpoint-chain.json"),serde_json::to_vec(&chain)?)?;fs::write(p.join("public.hex"),a::hex(public))?;
 println!("{}",serde_json::json!({"status":"PASS","anchors":chain.len(),"controls":controls,"scope":v.scope,"key_pin":kp,"final_anchor":prev,"fixture_clock":now,"admission":"HOLD","alternative_scenarios":true}));Ok(())
}
