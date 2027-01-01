//! Local, fixture-only serialized capacity accounting. Never reserves actual resources.
use crate::{turing_reservation_review as r};
use serde::{Serialize,Deserialize};
use std::{collections::{BTreeMap,BTreeSet},fs::{self,File,OpenOptions},io::{Read,Write},path::Path,os::unix::fs::{MetadataExt,OpenOptionsExt},thread,time::Duration};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(v:&T)->R<Vec<u8>>{serde_json::to_vec(v).map_err(err)}
const LIMIT:u64=131072;
pub struct Validated {genesis:String,capacity:[u64;4],charges:BTreeMap<String,([u64;3],u64)>}
impl Validated {
 pub fn new(ctx:&r::Context,b:&r::Signed<r::Budget>,g:&[r::Signed<r::Grant>],ck:&[u8],cp:&str,ak:&[u8],ap:&str)->R<Self>{
  let plan=r::review(ctx,b,g,ck,cp,ak,ap)?;
  let mut charges=BTreeMap::new();
  for x in g {let v=&x.body;need(charges.insert(v.proposal.clone(),([v.limits[0],v.limits[2],1],v.limits[3])).is_none(),"duplicate grant")?;}
  let mut grants=g.to_vec();grants.sort_by(|x,y|x.body.proposal.cmp(&y.body.proposal));
  let genesis=r::digest("turing/fixture-reservation-ledger-genesis/v1",&(&plan.budget,&plan.custody,cp,ap,&grants))?;
  Ok(Self{genesis,capacity:b.body.capacity,charges})
 }
 pub fn genesis(&self)->&str{&self.genesis}
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Body{pub revision:u64,pub previous:String,pub proposal:String,pub disposition:String,pub charged:[u64;3],pub total:[u64;3],pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Frame{pub body:Body,pub head:String}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Snapshot{pub revision:u64,pub head:String,pub total:[u64;3],pub proposals:BTreeSet<String>,pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
fn next(v:&Validated,s:&Snapshot,id:&str)->R<Frame>{
 need(s.revision<32&&!s.proposals.contains(id),"consumed or bound")?;
 let (charge,deadline)=v.charges.get(id).ok_or("unknown grant")?;
 let mut total=s.total;for i in 0..3{total[i]=total[i].checked_add(charge[i]).ok_or("overflow")?;}
 let fit=(0..3).all(|i|total[i]<=v.capacity[i])&&*deadline<=v.capacity[3];
 let body=Body{revision:s.revision+1,previous:s.head.clone(),proposal:id.into(),disposition:if fit{"FIT_REVIEW"}else{"HOLD_CAPACITY"}.into(),charged:if fit{*charge}else{[0;3]},total:if fit{total}else{s.total},fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()};
 let head=r::digest("turing/fixture-reservation-ledger-frame/v1",&body)?;Ok(Frame{body,head})
}
fn apply(s:&mut Snapshot,f:&Frame){s.revision=f.body.revision;s.head=f.head.clone();s.total=f.body.total;s.proposals.insert(f.body.proposal.clone());}
fn private(root:&Path)->R<()>{let m=fs::symlink_metadata(root).map_err(err)?;need(root.is_absolute()&&fs::canonicalize(root).map_err(err)?==root&&m.is_dir()&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o077==0,"private directory")}
fn secure(f:&File)->R<()>{let m=f.metadata().map_err(err)?;need(m.is_file()&&m.uid()==unsafe{libc::geteuid()}&&m.nlink()==1&&m.mode()&0o077==0&&m.len()<=LIMIT,"private bounded file")}
fn lock(root:&Path)->R<File>{private(root)?;let f=OpenOptions::new().read(true).write(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(root.join("account.lock")).map_err(err)?;secure(&f)?;for _ in 0..100 {match f.try_lock(){Ok(())=>return Ok(f),Err(std::fs::TryLockError::WouldBlock)=>thread::sleep(Duration::from_millis(10)),Err(e)=>return Err(err(e))}}Err("busy".into())}
fn open(root:&Path,v:&Validated)->R<(File,Snapshot)>{
 let path=root.join("account.jsonl");let mut f=OpenOptions::new().read(true).append(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(path).map_err(err)?;secure(&f)?;
 let mut bytes=vec![];(&mut f).take(LIMIT+1).read_to_end(&mut bytes).map_err(err)?;
 need(bytes.len()as u64<=LIMIT&&(bytes.is_empty()||bytes.ends_with(b"\n")),"torn or oversized")?;
 let mut s=Snapshot{revision:0,head:v.genesis.clone(),total:[0;3],proposals:BTreeSet::new(),fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()};
 let mut lines=bytes.strip_suffix(b"\n").unwrap_or(&bytes).split(|x|*x==b'\n');
 need(lines.next()==Some(v.genesis.as_bytes()),"budget genesis")?;
 for line in lines{
  let frame:Frame=serde_json::from_slice(line).map_err(err)?;
  need(raw(&frame)?==line&&next(v,&s,&frame.body.proposal)?==frame,"frame mismatch")?;apply(&mut s,&frame);
 }
 Ok((f,s))
}
pub fn initialize(root:&Path,v:&Validated)->R<Snapshot>{
 let _l=lock(root)?;let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(root.join("account.jsonl")).map_err(err)?;
 f.write_all(format!("{}\n",v.genesis).as_bytes()).map_err(err)?;f.sync_all().map_err(err)?;File::open(root).and_then(|d|d.sync_all()).map_err(err)?;Ok(open(root,v)?.1)
}
pub fn inspect(root:&Path,v:&Validated,pin:&str)->R<Snapshot>{let _l=lock(root)?;let (_,s)=open(root,v)?;need(s.head==pin,"external head mismatch")?;Ok(s)}
pub fn submit(root:&Path,v:&Validated,id:&str)->R<Frame>{
 let _l=lock(root)?;let (mut f,s)=open(root,v)?;let frame=next(v,&s,id)?;let mut b=raw(&frame)?;b.push(b'\n');
 need(f.metadata().map_err(err)?.len()+b.len()as u64<=LIMIT,"size")?;
 f.write_all(&b).and_then(|_|f.sync_all()).map_err(err)?;Ok(frame)
}
