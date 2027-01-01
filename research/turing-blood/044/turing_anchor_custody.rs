//! Local research custody for already signed inventory heads. Never grants execution.
use crate::{turing_inventory_anchor as a,turing_review_inventory::Evidence};
use serde::{Serialize,Deserialize};
use std::{fs::{self,File,OpenOptions},io::{Read,Write},path::Path,os::unix::fs::{MetadataExt,OpenOptionsExt}};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(x:&T)->R<Vec<u8>>{serde_json::to_vec(x).map_err(err)}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
const ZERO:&str="0000000000000000000000000000000000000000000000000000000000000000";
#[derive(Clone,Debug,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct State{pub schema:String,pub evidence_genesis:String,pub key_pin:String,pub revision:u64,pub anchor:String,pub head:String,pub chain_len:usize,pub issued:u64,pub previous_state:String,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool,pub admission:String}
pub fn identity(s:&State)->R<String>{let mut b=b"turing/anchor-custody/v1\0".to_vec();b.extend(raw(s)?);Ok(a::sha(&b))}
fn validate(s:&State)->R<()>{need(s.schema=="turing.anchor-custody.v1"&&[&s.evidence_genesis,&s.key_pin,&s.anchor,&s.head,&s.previous_state].iter().all(|v|pin(v))&&s.revision<=96&&(1..=97).contains(&s.chain_len)&&s.issued>0&&!s.execution_authorized&&!s.capacity_reserved&&!s.source_authenticated&&s.admission=="HOLD","custody contract")}
fn private(root:&Path)->R<()>{let m=fs::symlink_metadata(root).map_err(err)?;need(root.is_absolute()&&fs::canonicalize(root).map_err(err)?==root&&m.is_dir()&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o077==0,"private directory")}
fn file_ok(f:&File)->R<()>{let m=f.metadata().map_err(err)?;need(m.is_file()&&m.uid()==unsafe{libc::geteuid()}&&m.mode()&0o077==0&&m.nlink()==1,"private file")}
fn lock(root:&Path)->R<File>{private(root)?;let f=OpenOptions::new().read(true).write(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC).open(root.join("custody.lock")).map_err(err)?;file_ok(&f)?;f.try_lock().map_err(err)?;Ok(f)}
fn read(root:&Path,n:&str)->R<Option<State>>{
 let f=match OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC).open(root.join(n)){Ok(f)=>f,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(e)=>return Err(err(e))};
 file_ok(&f)?;let mut b=vec![];f.take(8193).read_to_end(&mut b).map_err(err)?;need(b.len()<=8192,"state size")?;let s:State=serde_json::from_slice(&b).map_err(err)?;validate(&s)?;need(raw(&s)?==b,"canonical state")?;Ok(Some(s))
}
fn sync(root:&Path)->R<()>{File::open(root).and_then(|d|d.sync_all()).map_err(err)}
fn id(s:&Option<State>)->R<String>{match s{Some(s)=>identity(s),None=>Ok(ZERO.into())}}
pub struct Candidate<'a>{pub evidence:&'a Evidence,pub ledger:&'a Path,pub chain:&'a[a::Anchor],pub public:&'a[u8],pub key_pin:&'a str,pub anchor_pin:&'a str,pub now:u64}
fn candidate(c:&Candidate,prior:&str)->R<State>{
 need(pin(prior),"prior pin")?;
 let r=a::verify(c.evidence,c.ledger,c.chain,c.public,c.key_pin,c.anchor_pin,c.now)?;
 let last=c.chain.last().ok_or("empty chain")?;
 let s=State{schema:"turing.anchor-custody.v1".into(),evidence_genesis:c.evidence.genesis()?,key_pin:c.key_pin.into(),revision:r.revision,anchor:r.anchor,head:r.head,chain_len:c.chain.len(),issued:last.body.issued,previous_state:prior.into(),execution_authorized:false,capacity_reserved:false,source_authenticated:false,admission:"HOLD".into()};
 validate(&s)?;Ok(s)
}
fn extension(old:&Option<State>,next:&State,c:&Candidate)->R<()>{
 need(id(old)?==next.previous_state,"stale prior")?;
 if let Some(o)=old{
  need(o.key_pin==next.key_pin&&o.evidence_genesis==next.evidence_genesis&&o.revision<next.revision&&o.issued<=next.issued&&o.chain_len<next.chain_len,"nonmonotonic or context mismatch")?;
  let prev=c.chain.get(o.chain_len-1).ok_or("missing predecessor")?;
  need(a::identity(prev)?==o.anchor&&prev.body.revision==o.revision&&prev.body.head==o.head,"anchor fork")?;
 }else{need(next.revision==0&&next.chain_len==1,"genesis required")?}
 Ok(())
}
pub fn inspect(root:&Path,expected:&str)->R<Option<State>>{let _l=lock(root)?;need(read(root,"state.next")?.is_none(),"pending intent")?;let s=read(root,"state.json")?;need(id(&s)?==expected,"external head")?;Ok(s)}
pub fn prepare(root:&Path,c:&Candidate,prior:&str,next_pin:&str)->R<State>{
 let _l=lock(root)?;need(read(root,"state.next")?.is_none(),"pending intent")?;
 let old=read(root,"state.json")?;let s=candidate(c,prior)?;extension(&old,&s,c)?;need(identity(&s)?==next_pin,"next pin")?;
 let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(root.join("state.next")).map_err(err)?;
 f.write_all(&raw(&s)?).and_then(|_|f.sync_all()).map_err(err)?;sync(root)?;Ok(s)
}
pub fn publish(root:&Path,c:&Candidate,prior:&str,next_pin:&str)->R<State>{
 let _l=lock(root)?;let old=read(root,"state.json")?;let staged=read(root,"state.next")?;
 let s=candidate(c,prior)?;need(identity(&s)?==next_pin,"next pin")?;
 if id(&old)?==next_pin{need(old.as_ref()==Some(&s)&&staged.is_none(),"conflicting published state")?;return Ok(s)}
 extension(&old,&s,c)?;need(staged.as_ref()==Some(&s),"missing or conflicting stage")?;
 fs::rename(root.join("state.next"),root.join("state.json")).map_err(err)?;sync(root)?;Ok(s)
}
