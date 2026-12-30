//! Local research intent coordinator, independent file from native graph snapshot.
//! Single cooperative writer; not independent trust custody or distributed consensus.
use crate::{Database,Error,Result,turing_blood_registry::{self as r,Context,Totals}};
use serde::{Serialize,Deserialize};
use sha2::{Sha256,Digest};
use std::{fs::{self,File,OpenOptions},io::{Read,Write},path::Path};
const MAX:usize=524288;
#[derive(Clone,Serialize,Deserialize,Debug)]
#[serde(deny_unknown_fields)]
struct Intent{batch:String,raw:String,next:String}
#[derive(Clone,Serialize,Deserialize,Debug)]
#[serde(deny_unknown_fields)]
struct State{version:u32,context:String,inventory:Vec<String>,head:String,pending:Option<Intent>}
fn need(b:bool,s:&str)->Result<()>{if b{Ok(())}else{Err(Error::Invalid(s.into()))}}
fn hash(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn lock(dir:&Path)->Result<File>{
 let p=dir.join("coordinator.lock");
 need(!fs::symlink_metadata(&p).is_ok_and(|m|m.file_type().is_symlink()),"coordinator lock symlink")?;
 let mut o=OpenOptions::new();o.read(true).write(true).create(true);
 #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;o.mode(0o600);}
 let f=o.open(p)?;match f.try_lock(){Ok(())=>Ok(f),Err(std::fs::TryLockError::WouldBlock)=>Err(Error::Conflict("coordinator busy".into())),Err(std::fs::TryLockError::Error(e))=>Err(e.into())}
}
fn check(s:&State,c:&Context)->Result<()>{
 let pin=c.identity()?;need(s.version==1&&s.context==pin&&s.inventory.windows(2).all(|w|w[0]<w[1])&&r::inventory_head(&pin,&s.inventory)?==s.head,"coordinator context or head")?;
 if let Some(i)=&s.pending{
  need(hash(i.raw.as_bytes())==i.batch&&!s.inventory.contains(&i.batch),"pending batch")?;
  crate::turing_blood_observation::project(i.raw.as_bytes(),&i.batch,&c.module,&c.manifest)?;
  let mut next=s.inventory.clone();next.push(i.batch.clone());
  need(r::inventory_head(&pin,&next)?==i.next,"pending head")?;
 }Ok(())
}
fn load(dir:&Path,c:&Context)->Result<State>{
 let p=dir.join("coordinator.json");need(!fs::symlink_metadata(&p)?.file_type().is_symlink(),"coordinator state symlink")?;
 let mut b=Vec::new();File::open(p)?.take((MAX+1) as u64).read_to_end(&mut b)?;need(b.len()<=MAX,"coordinator state bound")?;
 let s:State=serde_json::from_slice(&b)?;need(serde_json::to_vec(&s)?==b,"coordinator encoding")?;check(&s,c)?;Ok(s)
}
fn store(dir:&Path,s:&State)->Result<()>{
 let b=serde_json::to_vec(s)?;need(b.len()<=MAX,"coordinator state bound")?;
 let tmp=dir.join("coordinator.tmp");let dst=dir.join("coordinator.json");
 // Dedicated private directory, exclusive cooperative lock. A stale staging file
 // is never treated as committed; only this coordinator's staging path is removed.
 match fs::symlink_metadata(&tmp){Ok(m)=>{need(m.is_file()&&!m.file_type().is_symlink(),"staging path")?;fs::remove_file(&tmp)?;},Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},Err(e)=>return Err(e.into())}
 let mut o=OpenOptions::new();o.write(true).create_new(true);
 #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;o.mode(0o600);}
 let mut f=o.open(&tmp)?;f.write_all(&b)?;f.sync_all()?;drop(f);fs::rename(tmp,dst)?;File::open(dir)?.sync_all()?;Ok(())
}
pub fn initialize(dir:&Path,graph:&Path,c:&Context)->Result<()>{
 let _l=lock(dir)?;need(!dir.join("coordinator.json").exists(),"already initialized")?;
 let pin=c.identity()?;let h=r::inventory_head(&pin,&[])?;
 r::review_anchored(&Database::open(graph)?,c,&pin,&h)?;
 store(dir,&State{version:1,context:pin,inventory:vec![],head:h,pending:None})
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Boundary{IntentDurable,GraphPublished,HeadDurable}
/// A hook is provided for controlled process-interruption qualification only.
pub fn publish(dir:&Path,graph:&Path,c:&Context,raw:&[u8],batch:&str,mut hook:impl FnMut(Boundary))->Result<Totals>{
 let _l=lock(dir)?;let mut s=load(dir,c)?;
 if let Some(i)=&s.pending{need(i.batch==batch&&i.raw.as_bytes()==raw,"different pending intent")?;}
 else{
  r::review_anchored(&Database::open(graph)?,c,&s.context,&s.head)?;
  if s.inventory.iter().any(|b|b==batch){
   need(hash(raw)==batch,"replay payload")?;
   return r::review_anchored(&Database::open(graph)?,c,&s.context,&s.head)
  }
  crate::turing_blood_observation::project(raw,batch,&c.module,&c.manifest)?;
  let mut next=s.inventory.clone();next.push(batch.into());let next=r::inventory_head(&s.context,&next)?;
  s.pending=Some(Intent{batch:batch.into(),raw:std::str::from_utf8(raw).unwrap().into(),next});check(&s,c)?;store(dir,&s)?;
  hook(Boundary::IntentDurable);
 }
 let i=s.pending.as_ref().unwrap();
 r::ingest_anchored(graph,c,&s.context,i.raw.as_bytes(),&i.batch,&s.head,&i.next)?;
 hook(Boundary::GraphPublished);
 let totals=r::review_anchored(&Database::open(graph)?,c,&s.context,&i.next)?;
 s.inventory.push(i.batch.clone());s.inventory.sort();s.head=i.next.clone();s.pending=None;check(&s,c)?;store(dir,&s)?;
 hook(Boundary::HeadDurable);Ok(totals)
}
pub fn review(dir:&Path,graph:&Path,c:&Context)->Result<Totals>{
 let _l=lock(dir)?;let s=load(dir,c)?;need(s.pending.is_none(),"pending intent requires reconciliation")?;
 r::review_anchored(&Database::open(graph)?,c,&s.context,&s.head)
}
