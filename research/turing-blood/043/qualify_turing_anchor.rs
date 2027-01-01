use magnitude_strata_knowledge::{turing_review_inventory::Evidence,turing_inventory_anchor as a};
use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair}};
use std::{fs,path::Path};
fn sign(k:&Ed25519KeyPair,b:a::Body)->a::Anchor{let s=k.sign(&a::message(&b).unwrap());a::Anchor{body:b,signature:a::hex(s.as_ref())}}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert!(args.len()>=8);let p=Path::new(&args[2]);let e=Evidence::new(&fs::read(p.join("bundle.json"))?,&fs::read(p.join("result.json"))?,&args[3],&args[4])?;let ledger=p.join("ledger/inventory.jsonl");let now=args[5].parse::<u64>()?;let dir=Path::new(&args[6]);
 if args[1]=="make"{
  assert_eq!(args[7],"fixture-only");fs::create_dir(dir)?;
  let pkcs=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).map_err(|_|"fixture key generation")?;let key=Ed25519KeyPair::from_pkcs8(pkcs.as_ref()).map_err(|_|"fixture key parse")?;
  let pubkey=key.public_key().as_ref();let pin=a::sha(pubkey);let raw=fs::read(&ledger)?;let mut ends=vec![0];for(i,v)in raw.iter().enumerate(){if *v==b'\n'{ends.push(i+1)}}
  assert_eq!(ends.len(),97);let g=e.genesis()?;let mut chain=vec![];let mut prev="0".repeat(64);
  for r in (0..=96).step_by(8){let head=if r==0{g.clone()}else{serde_json::from_slice::<serde_json::Value>(&raw[ends[r-1]..ends[r]])?["head"].as_str().unwrap().into()};
   let b=a::Body{schema:"turing.inventory-anchor.v1".into(),evidence_genesis:g.clone(),revision:r as u64,head,ledger_sha256:a::sha(&raw[..ends[r]]),previous_anchor:prev,issued:now-12+(r/8)as u64,execution_authorized:false,capacity_reserved:false,admission:"HOLD".into()};
   let v=sign(&key,b);prev=a::identity(&v)?;chain.push(v);}
  let verify=|c:&[a::Anchor],k:&[u8],kp:&str,head:&str,t:u64|a::verify(&e,&ledger,c,k,kp,head,t);
  let good=verify(&chain,pubkey,&pin,&prev,now)?;let mut controls=vec![];
  assert!(verify(&chain,pubkey,&"0".repeat(64),&prev,now).is_err());controls.push("wrong key pin");
  assert!(verify(&chain,pubkey,&pin,&"0".repeat(64),now).is_err());controls.push("wrong external head");
  assert!(verify(&chain,pubkey,&pin,&prev,now+301).is_err());controls.push("stale anchor");
  assert!(verify(&chain,pubkey,&pin,&prev,now-1).is_err());controls.push("future anchor");
  assert!(verify(&chain[..12],pubkey,&pin,&prev,now).is_err());controls.push("rollback");
  let old=a::identity(&chain[11])?;assert!(verify(&chain[..12],pubkey,&pin,&old,now).is_err());controls.push("old anchor against current ledger");
  let mut c=chain.clone();c[3].signature="0".repeat(128);assert!(verify(&c,pubkey,&pin,&prev,now).is_err());controls.push("modified signature");
  for (label,edit) in [
   ("signed wrong predecessor",0),("signed wrong ledger",1),("signed authority escalation",2),("signed reservation escalation",3),("signed wrong evidence",4),("signed wrong revision",5),("signed wrong head",6)]{
   let mut c=chain.clone();let mut b=c.last().unwrap().body.clone();
   match edit{0=>b.previous_anchor="0".repeat(64),1=>b.ledger_sha256="0".repeat(64),2=>b.execution_authorized=true,3=>b.capacity_reserved=true,4=>b.evidence_genesis="0".repeat(64),5=>b.revision=88,_=>b.head="0".repeat(64)}
   let v=sign(&key,b);let id=a::identity(&v)?;*c.last_mut().unwrap()=v;assert!(verify(&c,pubkey,&pin,&id,now).is_err(),"{label}");controls.push(label);
  }
  fs::write(dir.join("public.hex"),a::hex(pubkey))?;fs::write(dir.join("chain.json"),serde_json::to_vec(&chain)?)?;
  fs::write(dir.join("anchor-pin.txt"),&prev)?;fs::write(dir.join("key-pin.txt"),&pin)?;
  println!("{}",serde_json::json!({"status":"PASS","fixture_only":true,"controls":controls,"review":good}));
 }else{
  assert_eq!(args[1],"verify");assert_eq!(args.len(),9);
  let chain:Vec<a::Anchor>=serde_json::from_slice(&a::read_bound(&dir.join("chain.json"),131072)?)?;let key=a::unhex(&fs::read_to_string(dir.join("public.hex"))?,32)?;
  println!("{}",serde_json::to_string(&a::verify(&e,&ledger,&chain,&key,&args[7],&args[8],now)?)?);
 }
 Ok(())
}
