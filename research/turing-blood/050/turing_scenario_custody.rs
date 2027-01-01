//! Local fixture custody of already verified alternative-scenario checkpoints.
//! No shared-pool admission or execution authority.
use crate::{turing_scenario_checkpoint as c,turing_reservation_review as d};
use serde::{Serialize,Deserialize};
use std::{fs::{self,File,OpenOptions},io::{Read,Write},path::Path,os::unix::fs::{MetadataExt,OpenOptionsExt}};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(x:&T)->R<Vec<u8>>{serde_json::to_vec(x).map_err(err)}
const ZERO:&str="0000000000000000000000000000000000000000000000000000000000000000";
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
#[derive(Clone,Debug,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct State{pub schema:String,pub scope:String,pub history_pin:String,pub key_pin:String,pub chain_tip:String,pub revision:u64,pub checkpoint:String,pub registry_state:String,pub prefixes:String,pub previous_state:String,pub alternative_scenarios:bool,pub fixture_only:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub admission:String}
pub fn identity(s:&State)->R<String>{d::digest("turing/scenario-custody/v1",s)}
pub struct VerifiedChain{scope:String,history_pin:String,key_pin:String,tip:String,checkpoints:Vec<(String,String,String)>}
impl VerifiedChain{
 pub fn new(v:&c::Verified,chain:&[c::Signed],key:&[u8],kp:&str,tip:&str,now:u64)->R<Self>{
  need(c::verify(v,chain,key,kp,tip,now)?==tip,"chain tip")?;
  let checkpoints=chain.iter().map(|x|Ok((c::identity(x)?,x.body.state.clone(),x.body.prefixes.clone()))).collect::<R<Vec<_>>>()?;
  Ok(Self{scope:v.scope.clone(),history_pin:v.history_pin.clone(),key_pin:kp.into(),tip:tip.into(),checkpoints})
 }
 pub fn candidate(&self,revision:u64,prior:&str)->R<State>{
  need(pin(prior),"prior pin")?;let (checkpoint,registry_state,prefixes)=self.checkpoints.get(revision as usize).ok_or("revision")?;
  Ok(State{schema:"turing.scenario-custody.v1".into(),scope:self.scope.clone(),history_pin:self.history_pin.clone(),key_pin:self.key_pin.clone(),chain_tip:self.tip.clone(),revision,checkpoint:checkpoint.clone(),registry_state:registry_state.clone(),prefixes:prefixes.clone(),previous_state:prior.into(),alternative_scenarios:true,fixture_only:true,capacity_reserved:false,execution_authorized:false,admission:"HOLD".into()})
 }
 fn check(&self,s:&State)->R<()>{need(self.candidate(s.revision,&s.previous_state)?==*s,"state checkpoint context")}
}
fn private(root:&Path)->R<()>{let m=fs::symlink_metadata(root).map_err(err)?;need(root.is_absolute()&&fs::canonicalize(root).map_err(err)?==root&&m.is_dir()&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o077==0,"private directory")}
fn file_ok(f:&File)->R<()>{let m=f.metadata().map_err(err)?;need(m.is_file()&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o077==0&&m.nlink()==1,"private file")}
fn lock(root:&Path)->R<File>{private(root)?;let f=OpenOptions::new().read(true).write(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC).open(root.join("custody.lock")).map_err(err)?;file_ok(&f)?;f.try_lock().map_err(err)?;Ok(f)}
fn read(root:&Path,n:&str,v:&VerifiedChain)->R<Option<State>>{
 let f=match OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC).open(root.join(n)){Ok(f)=>f,Err(e)if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(e)=>return Err(err(e))};
 file_ok(&f)?;let mut b=vec![];f.take(8193).read_to_end(&mut b).map_err(err)?;need(b.len()<=8192,"state bound")?;
 let s:State=serde_json::from_slice(&b).map_err(err)?;need(raw(&s)?==b,"canonical state")?;v.check(&s)?;Ok(Some(s))
}
fn id(s:&Option<State>)->R<String>{match s{Some(s)=>identity(s),None=>Ok(ZERO.into())}}
fn advance(old:&Option<State>,next:&State)->R<()>{
 need(id(old)?==next.previous_state,"external prior")?;
 need(match old{None=>next.revision==0,Some(s)=>s.revision.checked_add(1)==Some(next.revision)},"exact successor")
}
fn sync(root:&Path)->R<()>{File::open(root).and_then(|f|f.sync_all()).map_err(err)}
pub fn inspect(root:&Path,v:&VerifiedChain,pin:&str)->R<Option<State>>{
 let _l=lock(root)?;need(read(root,"state.next",v)?.is_none(),"pending intent")?;
 let s=read(root,"state.json",v)?;need(id(&s)?==pin,"external head")?;Ok(s)
}
pub fn prepare(root:&Path,v:&VerifiedChain,revision:u64,prior:&str,next_pin:&str)->R<State>{
 let _l=lock(root)?;need(read(root,"state.next",v)?.is_none(),"pending intent")?;
 let old=read(root,"state.json",v)?;let n=v.candidate(revision,prior)?;advance(&old,&n)?;need(identity(&n)?==next_pin,"external successor")?;
 let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(root.join("state.next")).map_err(err)?;
 f.write_all(&raw(&n)?).and_then(|_|f.sync_all()).map_err(err)?;sync(root)?;Ok(n)
}
pub fn publish(root:&Path,v:&VerifiedChain,revision:u64,prior:&str,next_pin:&str)->R<State>{
 let _l=lock(root)?;let old=read(root,"state.json",v)?;let staged=read(root,"state.next",v)?;
 let n=v.candidate(revision,prior)?;need(identity(&n)?==next_pin,"external successor")?;
 if id(&old)?==next_pin{need(old.as_ref()==Some(&n)&&staged.is_none(),"conflicting publication")?;return Ok(n)}
 advance(&old,&n)?;need(staged.as_ref()==Some(&n),"missing or mismatched intent")?;
 fs::rename(root.join("state.next"),root.join("state.json")).map_err(err)?;sync(root)?;Ok(n)
}
