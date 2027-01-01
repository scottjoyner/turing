//! Turing-specific durable review handoff, following the existing research queue's HOLD semantics.
//! A private local single-proposal ledger; never launches work or reserves resources.
use crate::turing_kernel_review as k;
use serde::{Deserialize,Serialize};
use sha2::{Digest,Sha256};
use std::{fs::{self,File,OpenOptions},io::{Read,Write},path::Path,os::unix::fs::{MetadataExt,OpenOptionsExt}};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(x:&T)->R<Vec<u8>>{serde_json::to_vec(x).map_err(err)}
fn digest<T:Serialize>(d:&str,x:&T)->R<String>{let mut h=Sha256::new();h.update(d.as_bytes());h.update([0]);h.update(raw(x)?);Ok(format!("{:x}",h.finalize()))}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub struct Proposal{pub policy:k::Policy,pub request:String,pub result:String}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub struct Claim{pub worker:String,pub at:u64,pub expires:u64,pub identity:String}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub enum Phase{Awaiting,Claimed,Recorded,Interrupted}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]#[serde(deny_unknown_fields)]pub struct State{pub schema:String,pub proposal:Proposal,pub id:String,pub revision:u64,pub phase:Phase,pub claim:Option<Claim>,pub terminal_at:Option<u64>,pub previous:Option<String>,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool,pub verdict_reuse_authorized:bool,pub admission:String}
pub fn head(s:&State)->R<String>{digest("magnitude/turing-review-state/v1",s)}
fn identity(p:&Proposal)->R<String>{digest("magnitude/turing-review-proposal/v1",p)}
fn claim_id(id:&str,worker:&str,at:u64,expires:u64)->R<String>{digest("magnitude/turing-review-claim/v1",&(id,worker,at,expires))}
fn valid_worker(w:&str)->bool{!w.is_empty()&&w.len()<=64&&w.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_')}
fn validate(s:&State,archive:&Path,bundle:&[u8])->R<()>{validate_with(s,|p|k::review(archive,bundle,&p.policy,&p.request))}
fn validate_with(s:&State,review:impl FnOnce(&Proposal)->R<k::Review>)->R<()>{need(s.schema=="magnitude.turing-review-handoff.v1"&&s.id==identity(&s.proposal)?&&!s.execution_authorized&&!s.capacity_reserved&&!s.source_authenticated&&!s.verdict_reuse_authorized&&s.admission=="HOLD","state authority")?;let r=review(&s.proposal)?;need(k::result_identity(&r)?==s.proposal.result,"review result")?;
 let mut genesis=s.clone();genesis.revision=0;genesis.phase=Phase::Awaiting;genesis.claim=None;genesis.terminal_at=None;genesis.previous=None;
 if s.phase==Phase::Awaiting{return need(*s==genesis,"genesis")}
 let c=s.claim.as_ref().ok_or("missing claim")?;need(valid_worker(&c.worker)&&c.at>0&&c.expires>c.at&&c.expires-c.at<=300&&c.identity==claim_id(&s.id,&c.worker,c.at,c.expires)?,"claim")?;
 let mut claimed=genesis.clone();claimed.revision=1;claimed.phase=Phase::Claimed;claimed.claim=Some(c.clone());claimed.previous=Some(head(&genesis)?);
 if s.phase==Phase::Claimed{return need(*s==claimed,"claimed state")}
 let t=s.terminal_at.ok_or("terminal time")?;need(s.revision==2&&s.previous.as_deref()==Some(&head(&claimed)?)&&match s.phase{Phase::Recorded=>t>=c.at&&t<c.expires,Phase::Interrupted=>t>=c.expires,_=>false},"terminal state")}
fn private(root:&Path)->R<()>{let m=fs::symlink_metadata(root).map_err(err)?;need(root.is_absolute()&&fs::canonicalize(root).map_err(err)?==root&&m.is_dir()&&m.mode()&0o077==0&&m.uid()==unsafe{libc::geteuid()},"private canonical directory")}
fn lock(root:&Path)->R<File>{private(root)?;let f=OpenOptions::new().read(true).write(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(root.join("handoff.lock")).map_err(err)?;let m=f.metadata().map_err(err)?;need(m.is_file()&&m.mode()&0o077==0&&m.nlink()==1&&m.uid()==unsafe{libc::geteuid()},"lock permissions")?;f.try_lock().map_err(err)?;Ok(f)}
fn read(root:&Path)->R<State>{let f=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(root.join("state.json")).map_err(err)?;let m=f.metadata().map_err(err)?;need(m.is_file()&&m.mode()&0o077==0&&m.nlink()==1&&m.uid()==unsafe{libc::geteuid()},"state permissions")?;let mut b=vec![];f.take(65537).read_to_end(&mut b).map_err(err)?;need(b.len()<=65536,"state bound")?;let s:State=serde_json::from_slice(&b).map_err(err)?;need(raw(&s)?==b,"canonical state")?;Ok(s)}
fn save(root:&Path,s:&State)->R<()>{let b=raw(s)?;need(b.len()<=65536,"state bound")?;let p=root.join("state.next");let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(&p).map_err(err)?;f.write_all(&b).and_then(|_|f.sync_all()).map_err(err)?;fs::rename(p,root.join("state.json")).map_err(err)?;File::open(root).and_then(|d|d.sync_all()).map_err(err)}
fn current(root:&Path,archive:&Path,bundle:&[u8],expected:&str)->R<State>{need(!root.join("state.next").exists(),"unresolved staged state")?;let s=read(root)?;need(head(&s)?==expected,"external head mismatch")?;validate(&s,archive,bundle)?;Ok(s)}
pub fn initialize(root:&Path,archive:&Path,bundle:&[u8],proposal:Proposal)->R<State>{let _l=lock(root)?;need(!root.join("state.json").exists()&&!root.join("state.next").exists(),"already initialized or staged")?;let s=State{schema:"magnitude.turing-review-handoff.v1".into(),id:identity(&proposal)?,proposal,revision:0,phase:Phase::Awaiting,claim:None,terminal_at:None,previous:None,execution_authorized:false,capacity_reserved:false,source_authenticated:false,verdict_reuse_authorized:false,admission:"HOLD".into()};validate(&s,archive,bundle)?;save(root,&s)?;Ok(s)}
pub fn inspect(root:&Path,archive:&Path,bundle:&[u8],expected:&str)->R<State>{let _l=lock(root)?;current(root,archive,bundle,expected)}
pub fn claim(root:&Path,archive:&Path,bundle:&[u8],expected:&str,worker:&str,at:u64,lease:u64)->R<State>{let _l=lock(root)?;let mut s=current(root,archive,bundle,expected)?;need(s.phase==Phase::Awaiting&&valid_worker(worker)&&at>0&&(1..=300).contains(&lease),"invalid claim")?;let expires=at.checked_add(lease).ok_or("lease overflow")?;s.claim=Some(Claim{worker:worker.into(),at,expires,identity:claim_id(&s.id,worker,at,expires)?});s.phase=Phase::Claimed;s.revision=1;s.previous=Some(expected.into());validate(&s,archive,bundle)?;save(root,&s)?;Ok(s)}
pub fn finish(root:&Path,archive:&Path,bundle:&[u8],expected:&str,claim:&str,at:u64,result:Option<&str>)->R<State>{let _l=lock(root)?;let mut s=current(root,archive,bundle,expected)?;let c=s.claim.as_ref().ok_or("missing claim")?;need(s.phase==Phase::Claimed&&c.identity==claim,"claim mismatch")?;s.phase=if let Some(r)=result{need(r==s.proposal.result&&at>=c.at&&at<c.expires,"invalid completion")?;Phase::Recorded}else{need(at>=c.expires,"lease still live")?;Phase::Interrupted};s.revision=2;s.terminal_at=Some(at);s.previous=Some(expected.into());validate(&s,archive,bundle)?;save(root,&s)?;Ok(s)}

pub mod inventory;
