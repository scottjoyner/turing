use magnitude_strata_knowledge::turing_review_inventory::{Evidence,Inventory,Event};
use std::{fs,io::Write,path::Path,os::unix::fs::DirBuilderExt};
fn main()->Result<(),Box<dyn std::error::Error>>{
 let a:Vec<_>=std::env::args().collect();assert_eq!(a.len(),6);
 let e=Evidence::new(&fs::read(&a[1])?,&fs::read(&a[2])?,&a[3],&a[4])?;
 let root=Path::new(&a[5]);fs::DirBuilder::new().mode(0o700).create(root)?;
 let path=root.join("inventory.jsonl");let mut head=e.genesis()?;let mut inv=Inventory::open(&path,&e,&head,true)?;
 let mut ids=vec![];let mut controls=0;let mut transitions=0;
 let mut chosen=vec![];let mut counts=[0,0];for i in 0..11664{if let Ok(p)=e.proposal(i){let j=usize::from(p.scope=="dom-required");if counts[j]<16{counts[j]+=1;chosen.push(p);}if counts==[16,16]{break}}}
 assert_eq!(counts,[16,16]);
 for p in chosen{let id=e.id(&p)?;let event=Event::Submit{proposal:p.clone()};inv.append(&head,event.clone())?;head=inv.snapshot().head.clone();transitions+=1;
  assert!(inv.append(&head,event.clone()).is_err());let mut wrong=p;wrong.catalog="0".repeat(64);assert!(inv.append(&head,Event::Submit{proposal:wrong}).is_err());controls+=2;ids.push(id);}
 assert!(e.proposal(0).is_err());controls+=1;
 let extra=(0..11664).filter_map(|i|e.proposal(i).ok()).find(|p|!ids.contains(&e.id(p).unwrap())).unwrap();
 assert!(inv.append(&head,Event::Submit{proposal:extra}).is_err());controls+=1;
 assert!(Inventory::open(&path,&e,&head,false).is_err());controls+=1;
 let snapshot=inv.snapshot().clone();drop(inv);let mut inv=Inventory::open(&path,&e,&head,false)?;assert_eq!(inv.snapshot(),&snapshot);
 for id in &ids{let old=head.clone();inv.append(&head,Event::Claim{id:id.clone(),worker:"review-worker".into(),at:100,expires:130})?;head=inv.snapshot().head.clone();transitions+=1;
  assert!(inv.append(&old,Event::Claim{id:id.clone(),worker:"other".into(),at:101,expires:131}).is_err());assert!(inv.append(&head,Event::Claim{id:id.clone(),worker:"other".into(),at:101,expires:131}).is_err());controls+=2;}
 drop(inv);let mut inv=Inventory::open(&path,&e,&head,false)?;
 for(i,id)in ids.iter().enumerate(){let claim=inv.snapshot().entries[id].claim.clone().unwrap();
  for (c,at,record) in [("wrong".into(),101,true),(claim.clone(),130,true),(claim.clone(),129,false)]{assert!(inv.append(&head,Event::Finish{id:id.clone(),claim:c,at,record}).is_err());controls+=1;}
  let record=i%2==0;let at=if record{101}else{130};let event=Event::Finish{id:id.clone(),claim,at,record};inv.append(&head,event.clone())?;head=inv.snapshot().head.clone();transitions+=1;assert!(inv.append(&head,event).is_err());controls+=1;}
 let final_state=inv.snapshot().clone();drop(inv);let inv=Inventory::open(&path,&e,&head,false)?;assert_eq!(inv.snapshot(),&final_state);drop(inv);
 let bytes=fs::read(&path)?;let bad=root.join("torn.jsonl");fs::copy(&path,&bad)?;fs::OpenOptions::new().append(true).open(&bad)?.write_all(b"{")?;assert!(Inventory::open(&bad,&e,&head,false).is_err());controls+=1;
 let bad=root.join("rollback.jsonl");let n=bytes.iter().rposition(|b|*b==b'\n').unwrap();let n=bytes[..n].iter().rposition(|b|*b==b'\n').unwrap();fs::copy(&path,&bad)?;fs::write(&bad,&bytes[..=n])?;assert!(Inventory::open(&bad,&e,&head,false).is_err());controls+=1;
 assert!(Inventory::open(&path,&e,&e.genesis()?,false).is_err());controls+=1;
 println!("{}",serde_json::json!({"status":"PASS","transitions":transitions,"controls":controls,"restart_checks":3,"snapshot":final_state}));Ok(())
}
