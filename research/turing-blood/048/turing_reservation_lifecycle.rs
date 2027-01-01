//! Local, fixture-only externally pinned lifecycle accounting. Never reserves actual resources.
use crate::{turing_reservation_review as r};
use serde::{Serialize,Deserialize};
use std::{collections::{BTreeMap},fs::{self,File,OpenOptions},io::{Read,Write},path::Path,os::unix::fs::{MetadataExt,OpenOptionsExt},thread,time::Duration};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(v:&T)->R<Vec<u8>>{serde_json::to_vec(v).map_err(err)}
const LIMIT:u64=131072;
pub struct Validated {genesis:String,capacity:[u64;4],issued:u64,expires:u64,charges:BTreeMap<String,([u64;3],u64,u64,u64)>}
impl Validated {
 pub fn new(ctx:&r::Context,b:&r::Signed<r::Budget>,g:&[r::Signed<r::Grant>],ck:&[u8],cp:&str,ak:&[u8],ap:&str)->R<Self>{
  let plan=r::review(ctx,b,g,ck,cp,ak,ap)?;
  let mut charges=BTreeMap::new();
  for x in g {let v=&x.body;need(charges.insert(v.proposal.clone(),([v.limits[0],v.limits[2],1],v.limits[3],v.issued,v.expires)).is_none(),"duplicate grant")?;}
  let mut grants=g.to_vec();grants.sort_by(|x,y|x.body.proposal.cmp(&y.body.proposal));
  let genesis=r::digest("turing/fixture-reservation-lifecycle-genesis/v1",&(&plan.budget,&plan.custody,cp,ap,&grants))?;
  Ok(Self{genesis,capacity:b.body.capacity,issued:b.body.issued,expires:b.body.expires,charges})
 }
 pub fn genesis(&self)->&str{&self.genesis}
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub enum Event{Submit{proposal:String,at:u64},Release{proposal:String,charge_head:String,at:u64},Expire{proposal:String,charge_head:String,at:u64}}
impl Event{fn at(&self)->u64{match self{Self::Submit{at,..}|Self::Release{at,..}|Self::Expire{at,..}=>*at}}}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Body{pub revision:u64,pub previous:String,pub event:Event,pub disposition:String,pub delta:[i64;3],pub total:[u64;3],pub lease_expires:Option<u64>,pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Frame{pub body:Body,pub head:String}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Entry{pub phase:String,pub charge:[u64;3],pub charge_head:Option<String>,pub expires:Option<u64>}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Snapshot{pub revision:u64,pub head:String,pub total:[u64;3],pub last_at:u64,pub entries:BTreeMap<String,Entry>,pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
fn next(v:&Validated,s:&Snapshot,event:&Event)->R<Frame>{
 let at=event.at();need(s.revision<64&&at>=s.last_at&&at>=v.issued&&at<=v.expires.checked_add(300).ok_or("clock overflow")?,"clock or revision")?;
 let mut total=s.total;let mut delta=[0i64;3];let disposition;let lease_expires;
 match event{
 Event::Submit{proposal,..}=>{
  need(s.entries.len()<32&&!s.entries.contains_key(proposal),"consumed or bound")?;
  let (charge,duration,issued,expires)=v.charges.get(proposal).ok_or("unknown grant")?;
  need(at>=*issued&&at<*expires&&at<v.expires,"expired or future grant")?;
  let mut proposed=total;for i in 0..3{proposed[i]=proposed[i].checked_add(charge[i]).ok_or("overflow")?;}
  let fit=(0..3).all(|i|proposed[i]<=v.capacity[i])&&*duration<=v.capacity[3];
  if fit{total=proposed;for i in 0..3{delta[i]=i64::try_from(charge[i]).map_err(err)?;}lease_expires=Some(at.checked_add(*duration).ok_or("lease overflow")?.min(*expires).min(v.expires));disposition="ACTIVE_REVIEW";}
  else{lease_expires=None;disposition="HOLD_CAPACITY";}
 }
 Event::Release{proposal,charge_head,..}|Event::Expire{proposal,charge_head,..}=>{
  let e=s.entries.get(proposal).ok_or("unknown proposal")?;
  need(e.phase=="ACTIVE_REVIEW"&&e.charge_head.as_ref()==Some(charge_head),"active charge identity")?;
  let expires=e.expires.ok_or("missing lease")?;
  let expiration=matches!(event,Event::Expire{..});
  need(if expiration{at>=expires}else{at<expires},"release/expiry window")?;
  for i in 0..3{total[i]=total[i].checked_sub(e.charge[i]).ok_or("underflow")?;delta[i]=-i64::try_from(e.charge[i]).map_err(err)?;}
  disposition=if expiration{"EXPIRED"}else{"RELEASED"};lease_expires=Some(expires);
 }
 }
 let body=Body{revision:s.revision+1,previous:s.head.clone(),event:event.clone(),disposition:disposition.into(),delta,total,lease_expires,fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()};
 let head=r::digest("turing/fixture-reservation-lifecycle-frame/v1",&body)?;Ok(Frame{body,head})
}
fn apply(s:&mut Snapshot,f:&Frame){
 s.revision=f.body.revision;s.head=f.head.clone();s.total=f.body.total;s.last_at=f.body.event.at();
 match &f.body.event{
 Event::Submit{proposal,..}=>{let active=f.body.disposition=="ACTIVE_REVIEW";s.entries.insert(proposal.clone(),Entry{phase:f.body.disposition.clone(),charge:f.body.delta.map(|x|x as u64),charge_head:if active{Some(f.head.clone())}else{None},expires:f.body.lease_expires});}
 Event::Release{proposal,..}|Event::Expire{proposal,..}=>{s.entries.get_mut(proposal).unwrap().phase=f.body.disposition.clone();}
 }
}
fn private(root:&Path)->R<()>{let m=fs::symlink_metadata(root).map_err(err)?;need(root.is_absolute()&&fs::canonicalize(root).map_err(err)?==root&&m.is_dir()&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o077==0,"private directory")}
fn secure(f:&File)->R<()>{let m=f.metadata().map_err(err)?;need(m.is_file()&&m.uid()==unsafe{libc::geteuid()}&&m.nlink()==1&&m.mode()&0o077==0&&m.len()<=LIMIT,"private bounded file")}
fn lock(root:&Path)->R<File>{private(root)?;let f=OpenOptions::new().read(true).write(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(root.join("account.lock")).map_err(err)?;secure(&f)?;for _ in 0..100 {match f.try_lock(){Ok(())=>return Ok(f),Err(std::fs::TryLockError::WouldBlock)=>thread::sleep(Duration::from_millis(10)),Err(e)=>return Err(err(e))}}Err("busy".into())}
fn open(root:&Path,v:&Validated)->R<(File,Snapshot)>{
 let path=root.join("account.jsonl");let mut f=OpenOptions::new().read(true).append(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(path).map_err(err)?;secure(&f)?;
 let mut bytes=vec![];(&mut f).take(LIMIT+1).read_to_end(&mut bytes).map_err(err)?;
 need(bytes.len()as u64<=LIMIT&&(bytes.is_empty()||bytes.ends_with(b"\n")),"torn or oversized")?;
 let mut s=Snapshot{revision:0,head:v.genesis.clone(),total:[0;3],last_at:v.issued,entries:BTreeMap::new(),fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()};
 let mut lines=bytes.strip_suffix(b"\n").unwrap_or(&bytes).split(|x|*x==b'\n');
 need(lines.next()==Some(v.genesis.as_bytes()),"budget genesis")?;
 for line in lines{
  let frame:Frame=serde_json::from_slice(line).map_err(err)?;
  need(raw(&frame)?==line&&next(v,&s,&frame.body.event)?==frame,"frame mismatch")?;apply(&mut s,&frame);
 }
 Ok((f,s))
}
pub fn initialize(root:&Path,v:&Validated)->R<Snapshot>{
 let _l=lock(root)?;let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(root.join("account.jsonl")).map_err(err)?;
 f.write_all(format!("{}\n",v.genesis).as_bytes()).map_err(err)?;f.sync_all().map_err(err)?;File::open(root).and_then(|d|d.sync_all()).map_err(err)?;Ok(open(root,v)?.1)
}
pub fn inspect(root:&Path,v:&Validated,pin:&str)->R<Snapshot>{let _l=lock(root)?;let (_,s)=open(root,v)?;need(s.head==pin,"external head mismatch")?;Ok(s)}
pub fn submit(root:&Path,v:&Validated,pin:&str,event:&Event)->R<Frame>{
 let _l=lock(root)?;let (mut f,s)=open(root,v)?;need(s.head==pin,"external head mismatch")?;let frame=next(v,&s,event)?;let mut b=raw(&frame)?;b.push(b'\n');
 need(f.metadata().map_err(err)?.len()+b.len()as u64<=LIMIT,"size")?;
 f.write_all(&b).and_then(|_|f.sync_all()).map_err(err)?;Ok(frame)
}

#[path = "turing_budget_registry.rs"]
pub mod registry;
