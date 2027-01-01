//! One local fixture namespace, one journal for all budgets and lifecycle transitions.
//! No real reservations or operational authorization.
use super::*;
use std::collections::BTreeSet;
const REG_LIMIT:u64=262144;
pub struct Registry{genesis:String,cap:[u64;3],budgets:BTreeMap<String,(String,Validated)>}
impl Registry{
 pub fn new(ctx:&r::Context,cases:&[(r::Signed<r::Budget>,Vec<r::Signed<r::Grant>>)],ck:&[u8],cp:&str,ak:&[u8],ap:&str,cap:[u64;3])->R<Self>{
  need(!cases.is_empty()&&cases.len()<=16&&cap[0]<=48*1073741824&&cap[1]<=12288&&cap[2]<=32,"registry bound")?;
  let mut budgets=BTreeMap::new();let mut nonces=BTreeSet::new();
  for (b,g) in cases{
   let v=Validated::new(ctx,b,g,ck,cp,ak,ap)?;
   let id=r::digest("turing/reservation-budget-id/v1",b)?;
   need(nonces.insert(b.body.nonce.clone()),"duplicate budget nonce")?;
   need(budgets.insert(id,(b.body.nonce.clone(),v)).is_none(),"duplicate budget identity")?;
  }
  let identities:Vec<_>=budgets.iter().map(|(id,(nonce,v))|(id,nonce,v.genesis())).collect();
  let genesis=r::digest("turing/fixture-budget-registry-genesis/v1",&(cp,ap,cap,identities))?;
  Ok(Self{genesis,cap,budgets})
 }
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub enum RegistryEvent{Register{budget:String,at:u64},Account{budget:String,event:Event}}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct RegistryBody{pub revision:u64,pub previous:String,pub event:RegistryEvent,pub account_frame:Option<Frame>,pub total:[u64;3],pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub source_authenticated:bool,pub admission:String}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct RegistryFrame{pub body:RegistryBody,pub head:String}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct RegistrySnapshot{pub revision:u64,pub head:String,pub total:[u64;3],pub last_at:u64,pub accounts:BTreeMap<String,Snapshot>,pub consumed:BTreeSet<String>,pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub source_authenticated:bool,pub admission:String}
fn empty(v:&Validated)->Snapshot{Snapshot{revision:0,head:v.genesis.clone(),total:[0;3],last_at:v.issued,entries:BTreeMap::new(),fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()}}
fn derive(v:&Registry,s:&RegistrySnapshot,event:&RegistryEvent)->R<(RegistryFrame,RegistrySnapshot)>{
 need(s.revision<128,"registry revision bound")?;
 let (id,at)=match event{RegistryEvent::Register{budget,at}=>(budget,*at),RegistryEvent::Account{budget,event}=>(budget,event.at())};
 let (_,b)=v.budgets.get(id).ok_or("unknown budget")?;
 need(at>=s.last_at&&at>=b.issued&&at<=b.expires.checked_add(300).ok_or("clock overflow")?,"registry clock")?;
 let mut n=s.clone();let account_frame;
 match event{
 RegistryEvent::Register{..}=>{
  need(at<b.expires&&!s.accounts.contains_key(id),"duplicate or expired budget")?;
  n.accounts.insert(id.clone(),empty(b));account_frame=None;
 }
 RegistryEvent::Account{event,..}=>{
  let a=n.accounts.get_mut(id).ok_or("unregistered budget")?;
  if let Event::Submit{proposal,..}=event{need(!s.consumed.contains(proposal),"globally consumed proposal")?;}
  let f=next(b,a,event)?;
  for j in 0..3 {
   let d=f.body.delta[j];
   n.total[j]=if d>=0{n.total[j].checked_add(d as u64).ok_or("global overflow")?}else{n.total[j].checked_sub(d.unsigned_abs()).ok_or("global underflow")?};
   need(n.total[j]<=v.cap[j],"shared capacity exceeded")?;
  }
  if let Event::Submit{proposal,..}=event{n.consumed.insert(proposal.clone());}
  apply(a,&f);account_frame=Some(f);
 }
 }
 for j in 0..3 {let total=n.accounts.values().try_fold(0u64,|sum,a|sum.checked_add(a.total[j])).ok_or("global sum")?;need(total==n.total[j],"global accounting invariant")?;}
 let body=RegistryBody{revision:s.revision+1,previous:s.head.clone(),event:event.clone(),account_frame,total:n.total,fixture_only:true,capacity_reserved:false,execution_authorized:false,source_authenticated:false,admission:"HOLD".into()};
 let head=r::digest("turing/fixture-budget-registry-frame/v1",&body)?;
 n.revision=body.revision;n.head=head.clone();n.last_at=at;
 Ok((RegistryFrame{body,head},n))
}
fn registry_open(root:&Path,v:&Registry)->R<(File,RegistrySnapshot)>{
 let mut f=OpenOptions::new().read(true).append(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(root.join("registry.jsonl")).map_err(err)?;
 secure(&f)?;
 let mut bytes=vec![];(&mut f).take(REG_LIMIT+1).read_to_end(&mut bytes).map_err(err)?;
 need(bytes.len()as u64<=REG_LIMIT&&bytes.ends_with(b"\n"),"torn or oversized registry")?;
 let mut lines=bytes.strip_suffix(b"\n").unwrap().split(|x|*x==b'\n');
 need(lines.next()==Some(v.genesis.as_bytes()),"registry genesis")?;
 let mut s=RegistrySnapshot{revision:0,head:v.genesis.clone(),total:[0;3],last_at:0,accounts:BTreeMap::new(),consumed:BTreeSet::new(),fixture_only:true,capacity_reserved:false,execution_authorized:false,source_authenticated:false,admission:"HOLD".into()};
 for line in lines{
  let f:RegistryFrame=serde_json::from_slice(line).map_err(err)?;
  let (expected,n)=derive(v,&s,&f.body.event)?;
  need(raw(&f)?==line&&expected==f,"registry frame mismatch")?;s=n;
 }
 Ok((f,s))
}
pub fn initialize_registry(root:&Path,v:&Registry)->R<RegistrySnapshot>{
 let _l=lock(root)?;let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(root.join("registry.jsonl")).map_err(err)?;
 f.write_all(format!("{}\n",v.genesis).as_bytes()).and_then(|_|f.sync_all()).map_err(err)?;File::open(root).and_then(|d|d.sync_all()).map_err(err)?;Ok(registry_open(root,v)?.1)
}
pub fn inspect_registry(root:&Path,v:&Registry,pin:&str)->R<RegistrySnapshot>{
 let _l=lock(root)?;let (_,s)=registry_open(root,v)?;need(s.head==pin,"external registry head mismatch")?;Ok(s)
}
pub fn mutate_registry(root:&Path,v:&Registry,pin:&str,event:&RegistryEvent)->R<RegistryFrame>{
 let _l=lock(root)?;let (mut f,s)=registry_open(root,v)?;need(s.head==pin,"external registry head mismatch")?;
 let (frame,_)=derive(v,&s,event)?;let mut b=raw(&frame)?;b.push(b'\n');
 need(f.metadata().map_err(err)?.len()+b.len()as u64<=LIMIT.min(REG_LIMIT),"registry size")?;
 f.write_all(&b).and_then(|_|f.sync_all()).map_err(err)?;Ok(frame)
}
