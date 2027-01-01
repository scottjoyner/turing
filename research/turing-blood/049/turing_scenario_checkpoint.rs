//! Retrospective signed checkpoints of alternative scenarios, not shared capacity.
use crate::{turing_fixture_registry as r,turing_inventory_anchor as a,turing_reservation_review as d};
use ring::signature::{UnparsedPublicKey,ED25519};
use serde::{Serialize,Deserialize};
use std::collections::BTreeMap;
type R<T>=Result<T,String>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn err(e:impl std::fmt::Display)->String{e.to_string()}
#[derive(Deserialize)]
struct Row{state_raw:String,head:String,case:u64,account_revision:u64}
#[derive(Deserialize)]
struct History{scope:String,review_pin:String,allowed:Vec<String>,initial:String,rows:Vec<Row>}
pub struct Verified{pub scope:String,pub history_pin:String,pub heads:Vec<String>,pub prefixes:Vec<String>}
pub fn prepare(raw:&[u8],pin:&str,final_raw:&[u8],final_pin:&str,accounts:&BTreeMap<String,Vec<u8>>)->R<Verified>{
 need(raw.len()<=524288&&a::sha(raw)==pin&&final_raw.len()<=65536&&a::sha(final_raw)==final_pin,"external input pins")?;
 let h:History=serde_json::from_slice(raw).map_err(err)?;
 let parsed:serde_json::Value=serde_json::from_slice(raw).map_err(err)?;
 need(parsed["status"]=="PASS"&&parsed["admission"]=="HOLD"&&h.rows.len()==37&&h.allowed.len()==4&&accounts.len()==4,"history contract")?;
 let mut s=r::empty(&h.review_pin,&h.allowed)?;need(s.scope==h.scope&&r::identity(&s)?==h.initial,"genesis")?;
 let mut heads=vec![h.initial];let mut prefixes=vec![d::digest("turing/scenario-prefix-set/v1",&s.accounts)?];
 for (i,row) in h.rows.iter().enumerate(){
  let n:r::Registry=serde_json::from_str(&row.state_raw).map_err(err)?;
  need(serde_json::to_string(&n).map_err(err)?==row.state_raw&&r::identity(&n)?==row.head,"canonical state identity")?;
  need(n.schema==s.schema&&n.scope==s.scope&&n.review_pin==s.review_pin&&n.allowed==s.allowed&&n.revision==(i+1)as u64&&n.previous.as_ref()==heads.last()&&n.alternative_scenarios&&!n.capacity_reserved&&!n.execution_authorized&&n.admission=="HOLD","state chain")?;
  need([3,5,6,7].contains(&row.case),"scenario label")?;
  let mut changes=0;
  for (k,v) in &n.accounts{
   need(n.allowed.binary_search(k).is_ok()&&v.genesis==*k,"account scope")?;
   let bytes=accounts.get(k).ok_or("missing account bytes")?;
   let len=usize::try_from(v.prefix_bytes).map_err(err)?;
   need(len>0&&len<=bytes.len()&&bytes.len()<=131072&&bytes[len-1]==b'\n'&&a::sha(&bytes[..len])==v.prefix_sha256,"prefix digest")?;
   let lines:Vec<_>=bytes[..len].split(|b|*b==b'\n').collect();
   need(lines.len()==v.revision as usize+2&&lines[0]==k.as_bytes(),"prefix length")?;
   if v.revision==0{need(v.head==*k&&v.total==[0;3],"account genesis")?}
   else{let f:serde_json::Value=serde_json::from_slice(lines[lines.len()-2]).map_err(err)?;need(f["head"]==v.head&&f["body"]["revision"]==v.revision&&f["body"]["total"]==serde_json::json!(v.total),"account head binding")?;}
   match s.accounts.get(k){Some(old) if old==v=>{},Some(old)=>{changes+=1;need(v.revision==old.revision+1&&v.revision==row.account_revision&&v.prefix_bytes>old.prefix_bytes&&a::sha(&bytes[..old.prefix_bytes as usize])==old.prefix_sha256,"account advance")?;},None=>{changes+=1;need(v.revision==0&&row.account_revision==0,"genesis registration")?;}}
  }
  need(changes==1&&s.accounts.keys().all(|k|n.accounts.contains_key(k)),"one-account transition")?;
  heads.push(row.head.clone());prefixes.push(d::digest("turing/scenario-prefix-set/v1",&n.accounts)?);s=n;
 }
 need(serde_json::to_vec(&s).map_err(err)?==final_raw&&parsed["final"]==heads.last().unwrap().as_str()&&s.accounts.len()==4&&s.accounts.values().all(|v|v.total==[0;3]),"final state")?;
 Ok(Verified{scope:h.scope,history_pin:pin.into(),heads,prefixes})
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Body{pub schema:String,pub scope:String,pub history_pin:String,pub revision:u64,pub state:String,pub prefixes:String,pub previous:String,pub issued:u64,pub alternative_scenarios:bool,pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Signed{pub body:Body,pub signature:String}
pub const DOMAIN:&str="turing/scenario-registry-checkpoint/v1";
pub fn identity(s:&Signed)->R<String>{d::digest("turing/scenario-registry-anchor/v1",s)}
pub fn verify(v:&Verified,chain:&[Signed],key:&[u8],kp:&str,final_anchor:&str,now:u64)->R<String>{
 need(key.len()==32&&a::sha(key)==kp&&chain.len()==v.heads.len()&&chain.len()==38,"key or chain inventory")?;
 let mut prev="0".repeat(64);let mut t=0;
 for (i,s) in chain.iter().enumerate(){
  let b=&s.body;
  need(b.schema==DOMAIN&&b.scope==v.scope&&b.history_pin==v.history_pin&&b.revision==i as u64&&b.state==v.heads[i]&&b.prefixes==v.prefixes[i]&&b.previous==prev&&b.issued>=t&&b.issued<=now&&b.issued>0&&b.alternative_scenarios&&b.fixture_only&&!b.capacity_reserved&&!b.execution_authorized&&b.admission=="HOLD","checkpoint context")?;
  UnparsedPublicKey::new(&ED25519,key).verify(&d::message(DOMAIN,b)?,&a::unhex(&s.signature,64)?).map_err(|_|"signature".to_owned())?;
  prev=identity(s)?;t=b.issued;
 }
 need(prev==final_anchor&&now-t<=300,"external anchor or freshness")?;Ok(prev)
}
