//! Two-role, fixture-only reservation feasibility review. No reservation or execution.
use crate::{turing_anchor_custody as c,turing_inventory_anchor as a,turing_review_inventory::{Evidence,Inventory,Snapshot}};
use ring::signature::{UnparsedPublicKey,ED25519};
use serde::{Serialize,Deserialize};
use std::{collections::BTreeSet,path::Path};
type R<T>=Result<T,String>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
pub fn message<T:Serialize>(domain:&str,v:&T)->R<Vec<u8>>{let mut b=domain.as_bytes().to_vec();b.push(0);b.extend(serde_json::to_vec(v).map_err(|e|e.to_string())?);Ok(b)}
pub fn digest<T:Serialize>(domain:&str,v:&T)->R<String>{Ok(a::sha(&message(domain,v)?))}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Budget{pub schema:String,pub custody:String,pub host_class:String,pub nonce:String,pub issued:u64,pub expires:u64,pub capacity:[u64;4],pub fixture_only:bool,pub execution_authorized:bool}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Grant{pub schema:String,pub custody:String,pub budget:String,pub proposal:String,pub decision:String,pub scope:String,pub limits:[u64;4],pub issued:u64,pub expires:u64,pub fixture_only:bool,pub execution_authorized:bool}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Signed<T>{pub body:T,pub signature:String}
pub const BUDGET_DOMAIN:&str="turing/reservation-budget-review/v1";
pub const GRANT_DOMAIN:&str="turing/reservation-grant-review/v1";
fn check<T:Serialize>(signed:&Signed<T>,domain:&str,public:&[u8])->R<()>{
 UnparsedPublicKey::new(&ED25519,public).verify(&message(domain,&signed.body)?,&a::unhex(&signed.signature,64)?).map_err(|_|"signature".into())
}
pub struct Context{snapshot:Snapshot,custody:String,now:u64}
impl Context{
 pub fn open(e:&Evidence,ledger:&Path,root:&Path,chain:&[a::Anchor],public:&[u8],key_pin:&str,anchor_pin:&str,custody_pin:&str,now:u64)->R<Self>{
  let s=c::inspect(root,custody_pin)?.ok_or("missing custody")?;
  let r=a::verify(e,ledger,chain,public,key_pin,anchor_pin,now)?;
  need(s.evidence_genesis==e.genesis()?&&s.anchor==r.anchor&&s.revision==r.revision&&s.head==r.head&&s.key_pin==key_pin&&s.chain_len==chain.len()&&s.issued==chain.last().ok_or("chain")?.body.issued,"custody binding")?;
  let inv=Inventory::open(ledger,e,&s.head,false)?;
  Ok(Self{snapshot:inv.snapshot().clone(),custody:custody_pin.into(),now})
 }
 pub fn snapshot(&self)->&Snapshot{&self.snapshot}
}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Row{pub proposal:String,pub disposition:String,pub charged:[u64;3]}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Plan{pub budget:String,pub custody:String,pub rows:Vec<Row>,pub hypothetical_total:[u64;3],pub fixture_only:bool,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool,pub admission:String}
pub fn review(ctx:&Context,b:&Signed<Budget>,grants:&[Signed<Grant>],capacity_key:&[u8],capacity_pin:&str,approval_key:&[u8],approval_pin:&str)->R<Plan>{
 need(capacity_key.len()==32&&approval_key.len()==32&&capacity_key!=approval_key&&a::sha(capacity_key)==capacity_pin&&a::sha(approval_key)==approval_pin,"separate key pins")?;
 check(b,BUDGET_DOMAIN,capacity_key)?;let v=&b.body;
 need(v.schema=="turing.reservation-budget-review.v1"&&v.custody==ctx.custody&&v.host_class=="fixture-x1-370"&&v.fixture_only&&!v.execution_authorized,"budget context")?;
 need(v.nonce.len()==64&&a::unhex(&v.nonce,32).is_ok()&&v.issued>0&&v.issued<=ctx.now&&ctx.now<v.expires&&v.expires-v.issued<=300,"budget window")?;
 need(v.capacity[0]<=48*1073741824&&v.capacity[1]<=12288&&v.capacity[2]<=32&&v.capacity[3]<=30,"budget bounds")?;
 need(grants.len()<=32,"grant bound")?;
 let id=digest("turing/reservation-budget-id/v1",b)?;let mut seen=BTreeSet::new();let mut items=vec![];
 for g in grants{
  check(g,GRANT_DOMAIN,approval_key)?;let x=&g.body;
  need(x.schema=="turing.reservation-grant-review.v1"&&x.custody==ctx.custody&&x.budget==id&&x.fixture_only&&!x.execution_authorized,"grant context")?;
  need(x.issued>=v.issued&&x.issued<=ctx.now&&ctx.now<x.expires&&x.expires<=v.expires&&x.expires-x.issued<=300,"grant window")?;
  need(seen.insert(x.proposal.clone()),"duplicate grant")?;
  let e=ctx.snapshot.entries.get(&x.proposal).ok_or("unknown proposal")?;
  need(e.phase=="Recorded"&&x.decision==e.proposal.decision_sha256&&x.scope==e.proposal.scope&&x.limits==e.proposal.qualified_limits,"recorded proposal binding")?;
  need(x.limits[0]>0&&x.limits[1]==0&&x.limits[2]>0&&x.limits[3]>0,"qualified limits")?;
  items.push(x);
 }
 items.sort_by(|x,y|x.proposal.cmp(&y.proposal));
 let mut total=[0u64;3];let mut rows=vec![];
 for x in items{
  let charge=[x.limits[0],x.limits[2],1];
  let mut next=total;for i in 0..3{next[i]=next[i].checked_add(charge[i]).ok_or("overflow")?;}
  let fits=(0..3).all(|i|next[i]<=v.capacity[i])&&x.limits[3]<=v.capacity[3];
  if fits{total=next;}
  rows.push(Row{proposal:x.proposal.clone(),disposition:if fits{"FIT_REVIEW"}else{"HOLD_CAPACITY"}.into(),charged:if fits{charge}else{[0;3]}});
 }
 Ok(Plan{budget:id,custody:ctx.custody.clone(),rows,hypothetical_total:total,fixture_only:true,execution_authorized:false,capacity_reserved:false,source_authenticated:false,admission:"HOLD".into()})
}
