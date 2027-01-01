use magnitude_strata_knowledge::{turing_reservation_review as r,turing_inventory_anchor as a,turing_review_inventory::Evidence};
use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair}};
use std::{fs,path::Path};
fn key()->Ed25519KeyPair{let b=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();Ed25519KeyPair::from_pkcs8(b.as_ref()).unwrap()}
fn sign<T:serde::Serialize>(k:&Ed25519KeyPair,d:&str,body:T)->r::Signed<T>{let signature=a::hex(k.sign(&r::message(d,&body).unwrap()).as_ref());r::Signed{body,signature}}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();assert_eq!(args.len(),5);let p=Path::new(&args[1]);let now=args[2].parse::<u64>()?;let e=Evidence::new(&fs::read(p.join("bundle.json"))?,&fs::read(p.join("result.json"))?,&args[3],&args[4])?;
 let chain:Vec<a::Anchor>=serde_json::from_slice(&fs::read(p.join("anchor-fixture/chain.json"))?)?;let anchor_public=a::unhex(&fs::read_to_string(p.join("anchor-fixture/public.hex"))?,32)?;let anchor_pin=fs::read_to_string(p.join("anchor-fixture/anchor-pin.txt"))?;let anchor_kp=fs::read_to_string(p.join("anchor-fixture/key-pin.txt"))?;
 let cp="602bdc74c60ccf6a2b124f1dfe566e0782f25000783b5c46c754e731c73176d0";
 let ctx=r::Context::open(&e,&p.join("ledger/inventory.jsonl"),&p.join("custody"),&chain,&anchor_public,&anchor_kp,&anchor_pin,cp,now)?;
 let cap=key();let approval=key();let ck=cap.public_key().as_ref();let ak=approval.public_key().as_ref();let cpin=a::sha(ck);let apin=a::sha(ak);
 let review=|b:&r::Signed<r::Budget>,g:&[r::Signed<r::Grant>]|r::review(&ctx,b,g,ck,&cpin,ak,&apin);
 let mut scenarios=vec![];let mut controls=vec![];
 let unit=1610612736u64;
 for (i,capacity) in [[0,0,0,30],[unit,384,1,30],[2*unit,768,2,30],[4*unit,1536,4,30],[8*unit,3072,8,30],[4*unit,768,4,30],[4*unit,1536,2,30],[4*unit,1536,4,29],[16*unit,6144,16,30]].into_iter().enumerate(){
  let body=r::Budget{schema:"turing.reservation-budget-review.v1".into(),custody:cp.into(),host_class:"fixture-x1-370".into(),nonce:format!("{:064x}",i+1),issued:now-1,expires:now+60,capacity,fixture_only:true,execution_authorized:false};
  let b=sign(&cap,r::BUDGET_DOMAIN,body);let id=r::digest("turing/reservation-budget-id/v1",&b)?;
  let mut g=vec![];
  for (pid,entry) in &ctx.snapshot().entries{
   if entry.phase!="Recorded"{continue}
   g.push(sign(&approval,r::GRANT_DOMAIN,r::Grant{schema:"turing.reservation-grant-review.v1".into(),custody:cp.into(),budget:id.clone(),proposal:pid.clone(),decision:entry.proposal.decision_sha256.clone(),scope:entry.proposal.scope.clone(),limits:entry.proposal.qualified_limits,issued:now-1,expires:now+60,fixture_only:true,execution_authorized:false}));
  }
  assert_eq!(g.len(),16);let plan=review(&b,&g)?;let mut reverse=g.clone();reverse.reverse();assert_eq!(review(&b,&reverse)?,plan);
  let fit=plan.rows.iter().filter(|x|x.disposition=="FIT_REVIEW").count();assert_eq!(fit,[0,1,2,4,8,2,2,0,16][i]);
  if i==3{
   let mut invalid=g.clone();invalid.push(g[0].clone());assert!(review(&b,&invalid).is_err());controls.push("duplicate grant");
   let mut invalid=g.clone();invalid[0].signature="0".repeat(128);assert!(review(&b,&invalid).is_err());controls.push("modified signature");
   for (label,j) in [("wrong custody",0),("wrong budget",1),("wrong decision",2),("wrong scope",3),("smaller unqualified memory",4),("expired grant",5),("grant authority escalation",6),("interrupted proposal",7),("unknown proposal",8),("grant nonfixture",9)]{
    let mut invalid=g.clone();let mut x=g[0].body.clone();
    match j{0=>x.custody="0".repeat(64),1=>x.budget="0".repeat(64),2=>x.decision="0".repeat(64),3=>x.scope="other".into(),4=>x.limits[0]=1,5=>x.expires=now,6=>x.execution_authorized=true,7=>{let (pid,e)=ctx.snapshot().entries.iter().find(|(_,e)|e.phase=="Interrupted").unwrap();x.proposal=pid.clone();x.decision=e.proposal.decision_sha256.clone();x.scope=e.proposal.scope.clone();x.limits=e.proposal.qualified_limits},8=>x.proposal="0".repeat(64),_=>x.fixture_only=false}
    invalid[0]=sign(&approval,r::GRANT_DOMAIN,x);assert!(review(&b,&invalid).is_err(),"{label}");controls.push(label);
   }
   for (label,j) in [("expired budget",0),("budget authority escalation",1),("oversized budget",2),("wrong host class",3),("budget nonfixture",4),("budget wrong custody",5)]{
    let mut x=b.body.clone();match j{0=>x.expires=now,1=>x.execution_authorized=true,2=>x.capacity[0]=u64::MAX,3=>x.host_class="other".into(),4=>x.fixture_only=false,_=>x.custody="0".repeat(64)}
    assert!(review(&sign(&cap,r::BUDGET_DOMAIN,x),&g).is_err());controls.push(label);
   }
   assert!(r::review(&ctx,&b,&g,ck,&cpin,ck,&cpin).is_err());controls.push("same key roles");
   assert!(r::review(&ctx,&b,&g,ck,&"0".repeat(64),ak,&apin).is_err());controls.push("wrong external key pin");
  }
  scenarios.push(serde_json::json!({"budget":b,"grants":g,"plan":plan,"fit":fit}));
 }
 println!("{}",serde_json::json!({"status":"PASS","fixture_only":true,"capacity_public":a::hex(ck),"approval_public":a::hex(ak),"capacity_pin":cpin,"approval_pin":apin,"scenarios":scenarios,"controls":controls,"order_replays":9,"admission":"HOLD"}));Ok(())
}
