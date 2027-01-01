//! Bounded local review inventory. Historical recommendations are never execution grants.
use serde::{Deserialize,Serialize};
use serde_json::Value;
use sha2::{Digest,Sha256};
use std::{collections::BTreeMap,fs::{File,OpenOptions},io::{Read,Write},path::Path,os::unix::fs::{MetadataExt,OpenOptionsExt}};
type R<T>=Result<T,String>;
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn raw<T:Serialize>(x:&T)->R<Vec<u8>>{serde_json::to_vec(x).map_err(err)}
fn sha(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn domain<T:Serialize>(d:&str,x:&T)->R<String>{let mut h=Sha256::new();h.update(d);h.update([0]);h.update(raw(x)?);Ok(format!("{:x}",h.finalize()))}
fn text(v:&Value,k:&str)->R<String>{v[k].as_str().map(str::to_owned).ok_or_else(||format!("missing {k}"))}
fn num(v:&Value,k:&str)->R<u64>{v[k].as_u64().ok_or_else(||format!("missing {k}"))}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
const MAX_PROPOSALS:usize=32;
const MAX_BYTES:u64=262144;
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Proposal{pub index:usize,pub decision_sha256:String,pub world_request:String,pub world_receipt:String,pub world:String,pub catalog:String,pub source:String,pub scope:String,pub mode:String,pub review_limits:[u64;3],pub qualified_limits:[u64;4]}
pub struct Evidence{bundle:Value,result:Value,root:String}
impl Evidence{
 pub fn new(b:&[u8],r:&[u8],bp:&str,rp:&str)->R<Self>{
  need(b.len()<=2097152&&r.len()<=16777216&&sha(b)==bp&&sha(r)==rp,"external pins")?;
  let bundle:Value=serde_json::from_slice(b).map_err(err)?;let result:Value=serde_json::from_slice(r).map_err(err)?;
  need(bundle["schema"]=="turing.kernel-world-review.v1"&&result["schema"]=="turing.native-kernel-world-review.v1"&&result["input_sha256"]==bp&&result["admission"]=="HOLD","evidence contract")?;
  for v in [&bundle,&result]{need(v["execution_authorized"]==false&&v["source_authenticated"]==false,"authority")?}
  need(bundle["pairs"].as_array().map(Vec::len)==Some(216)&&bundle["arms"].as_array().map(Vec::len)==Some(8)&&result["decisions"].as_array().map(Vec::len)==Some(11664),"inventory")?;
  Ok(Self{bundle,result,root:domain("turing/inventory/evidence/v1",&(bp,rp))?})
 }
 pub fn proposal(&self,i:usize)->R<Proposal>{
  let d=self.result["decisions"].get(i).ok_or("index")?;
  let wr=text(d,"world_request_sha256")?;let wc=text(d,"world_receipt_sha256")?;
  let review=text(d,"review")?;let (layout,mode)=review.split_once(':').ok_or("HOLD decision")?;
  need(["xy","xz"].contains(&layout)&&["baseline","decoded"].contains(&mode)&&d["admission"]=="HOLD"&&d["execution_authorized"]==false,"decision contract")?;
  let scope=text(d,"scope")?;need(scope=="runtime"||(scope=="dom-required"&&mode=="baseline"),"scope")?;
  let cs=d["checks"].as_array().ok_or("checks")?;let matching:Vec<_>=cs.iter().filter(|c|c["layout"]==layout&&c["mode"]==mode).collect();
  need(matching.len()==1&&matching[0]["node_failed"].as_array().is_some_and(Vec::is_empty)&&matching[0]["kernel_failed"]==serde_json::json!([false,false,false,false]),"candidate failed")?;
  let mut pairs=vec![];for p in self.bundle["pairs"].as_array().ok_or("pairs")?{if p["receipt"]["receipt"]["request_sha256"]==wr&&p["receipt"]["receipt_sha256"]==wc{pairs.push(p)}}
  need(pairs.len()==1,"world pair")?;let p=pairs[0];let q=&p["request"];let rec=&p["receipt"]["receipt"];
  need(sha(&raw(q)?)==wr&&sha(&raw(rec)?)==wc&&q["execution_authorized"]==false&&rec["execution_authorized"]==false&&rec["admission"]=="HOLD"&&rec["world"]==q["world"],"world commitment")?;
  let catalog=text(&q["catalogs"],layout)?;let mut source=None;let mut count=0;let mut qualified=None;
  for a in self.bundle["arms"].as_array().ok_or("arms")?{let b:Value=serde_json::from_str(a["request_raw"].as_str().ok_or("raw request")?).map_err(err)?;
   if b["layout"]==layout&&b["mode"]==mode{need(b["catalog"]==catalog,"catalog")?;let s=text(&b,"source")?;need(source.as_ref().is_none_or(|x|x==&s),"source mismatch")?;source=Some(s);
   let k:Value=serde_json::from_str(a["kernel"]["request.json"].as_str().ok_or("kernel request")?).map_err(err)?;
   let lim=[num(&k,"memory_max")?,num(&k,"swap_max")?,num(&k,"tasks_max")?,num(&k,"deadline_sec")?];
   need(qualified.is_none_or(|x|x==lim),"qualified limits mismatch")?;qualified=Some(lim);count+=1;}
  }
  need(count==2&&pin(&catalog),"arm inventory")?;
  Ok(Proposal{index:i,decision_sha256:sha(&raw(d)?),world_request:wr,world_receipt:wc,world:text(q,"world")?,catalog,source:source.ok_or("source")?,scope,mode:mode.into(),review_limits:[num(d,"kernel_memory_review_limit")?,num(d,"task_review_limit")?,num(d,"service_elapsed_review_limit_ms")?],qualified_limits:qualified.ok_or("qualified")?})
 }
 pub fn id(&self,p:&Proposal)->R<String>{domain("turing/inventory/proposal/v1",&(&self.root,p))}
 pub fn genesis(&self)->R<String>{domain("turing/inventory/genesis/v1",&self.root)}
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub enum Event{Submit{proposal:Proposal},Claim{id:String,worker:String,at:u64,expires:u64},Finish{id:String,claim:String,at:u64,record:bool}}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
struct Frame{revision:u64,previous:String,event:Event,head:String}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Entry{pub proposal:Proposal,pub phase:String,pub claim:Option<String>,pub claimed_at:u64,pub expires:u64}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
pub struct Snapshot{pub revision:u64,pub head:String,pub entries:BTreeMap<String,Entry>,pub execution_authorized:bool,pub capacity_reserved:bool,pub source_authenticated:bool,pub admission:String}
pub struct Inventory<'a>{f:File,e:&'a Evidence,s:Snapshot,poisoned:bool}
fn apply(e:&Evidence,s:&mut Snapshot,f:&Frame)->R<()>{
 need(f.previous==s.head&&f.revision==s.revision+1&&f.head==domain("turing/inventory/frame/v1",&(f.revision,&f.previous,&f.event))?,"chain")?;
 match &f.event{
 Event::Submit{proposal:p}=>{need(e.proposal(p.index)?==*p&&s.entries.len()<MAX_PROPOSALS,"proposal or capacity")?;let id=e.id(p)?;need(!s.entries.contains_key(&id),"duplicate")?;s.entries.insert(id,Entry{proposal:p.clone(),phase:"Awaiting".into(),claim:None,claimed_at:0,expires:0});}
 Event::Claim{id,worker,at,expires}=>{let x=s.entries.get_mut(id).ok_or("unknown proposal")?;need(x.phase=="Awaiting"&&!worker.is_empty()&&worker.len()<=64&&worker.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_')&&*at>0&&*expires>*at&&expires-at<=300,"claim")?;x.phase="Claimed".into();x.claim=Some(f.head.clone());x.claimed_at=*at;x.expires=*expires;}
 Event::Finish{id,claim,at,record}=>{let x=s.entries.get_mut(id).ok_or("unknown proposal")?;need(x.phase=="Claimed"&&x.claim.as_ref()==Some(claim)&&if *record{*at>=x.claimed_at&&*at<x.expires}else{*at>=x.expires},"finish")?;x.phase=if *record{"Recorded"}else{"Interrupted"}.into();}
 }
 s.revision=f.revision;s.head=f.head.clone();Ok(())
}
impl<'a> Inventory<'a>{
 pub fn open(path:&Path,e:&'a Evidence,expected:&str,new:bool)->R<Self>{
  let dir=path.parent().ok_or("parent")?;let m=std::fs::symlink_metadata(dir).map_err(err)?;
  need(path.is_absolute()&&std::fs::canonicalize(dir).map_err(err)?==dir&&m.is_dir()&&m.mode()&0o077==0&&m.uid()==unsafe{libc::geteuid()},"private canonical parent")?;
  if new{need(expected==e.genesis()?,"genesis head")?;}
  let mut o=OpenOptions::new();o.read(true).append(true).create_new(new).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK);
  let mut f=o.open(path).map_err(err)?;let m=f.metadata().map_err(err)?;need(m.is_file()&&m.mode()&0o077==0&&m.uid()==unsafe{libc::geteuid()}&&m.nlink()==1&&m.len()<=MAX_BYTES,"ledger file")?;f.try_lock().map_err(err)?;
  let mut s=Snapshot{revision:0,head:e.genesis()?,entries:BTreeMap::new(),execution_authorized:false,capacity_reserved:false,source_authenticated:false,admission:"HOLD".into()};
  let mut b=vec![];(&mut f).take(MAX_BYTES+1).read_to_end(&mut b).map_err(err)?;need(b.len() as u64<=MAX_BYTES&&(b.is_empty()||b.ends_with(b"\n")),"torn or oversized")?;
  for l in b.strip_suffix(b"\n").unwrap_or(&b).split(|c|*c==b'\n').filter(|_|!b.is_empty()){let frame:Frame=serde_json::from_slice(l).map_err(err)?;need(raw(&frame)?==l&&s.revision<96,"canonical frame or bound")?;apply(e,&mut s,&frame)?;}
  need(s.head==expected,"external head")?;
  if new{f.sync_all().map_err(err)?;File::open(dir).and_then(|d|d.sync_all()).map_err(err)?;}
  Ok(Self{f,e,s,poisoned:false})
 }
 pub fn snapshot(&self)->&Snapshot{&self.s}
 pub fn append(&mut self,expected:&str,event:Event)->R<()>{
  need(!self.poisoned&&expected==self.s.head&&self.s.revision<96,"stale head or poisoned")?;
  let revision=self.s.revision+1;let previous=self.s.head.clone();let head=domain("turing/inventory/frame/v1",&(revision,&previous,&event))?;let frame=Frame{revision,previous,event,head};let mut next=self.s.clone();apply(self.e,&mut next,&frame)?;
  let mut b=raw(&frame)?;b.push(b'\n');need(self.f.metadata().map_err(err)?.len()+b.len() as u64<=MAX_BYTES,"ledger size")?;
  if let Err(e)=self.f.write_all(&b).and_then(|_|self.f.sync_all()){self.poisoned=true;return Err(err(e))}self.s=next;Ok(())
 }
}
