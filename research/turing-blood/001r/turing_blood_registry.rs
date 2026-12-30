//! Bounded research registry. Caller-pinned context; no execution authorization.
use crate::{Database,Error,Result,model::{Namespace,Node,Edge},turing_blood_observation as prior};
use serde_json::{Value,json};
use sha2::{Sha256,Digest};
use std::{collections::{BTreeMap,BTreeSet},path::Path};
const MAX_BATCHES:usize=64;
const MAX_UNIQUE:usize=4096;
fn need(b:bool,s:&str)->Result<()>{if b{Ok(())}else{Err(Error::Invalid(s.into()))}}
fn hex(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn hash(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
#[derive(Clone)]
pub struct Context{pub session:String,pub module:String,pub manifest:String}
impl Context{
 pub fn identity(&self)->Result<String>{
  need(hex(&self.session)&&hex(&self.module)&&hex(&self.manifest),"context pin shape")?;
  Ok(hash(format!("turing/blood/registry/v1:{}:{}:{}",self.session,self.module,self.manifest).as_bytes()))
 }
}
#[derive(Debug,PartialEq,Eq)]
pub struct Totals{pub batches:usize,pub unique:usize,pub committed:u64,pub aborted:u64,pub elapsed_us:u64}
fn node(id:&str,label:&str,p:Value)->Node{Node{id:id.into(),labels:BTreeSet::from([label.into()]),properties:p.as_object().unwrap().iter().map(|(k,v)|(k.clone(),v.clone())).collect(),embedding:vec![0.0]}}
fn same(a:&Namespace,b:&Namespace)->bool{a.representation_id==b.representation_id&&a.dimension==b.dimension&&a.nodes==b.nodes&&a.edges==b.edges}
fn project(c:&Context,pin:&str,batches:&BTreeMap<String,Vec<u8>>)->Result<(Namespace,Totals)>{
 let ctx=c.identity()?;need(ctx==pin&&batches.len()<=MAX_BATCHES,"context or batch capacity")?;
 let mut nodes=BTreeMap::new();let mut edges=BTreeMap::new();let mut records:BTreeMap<u64,Value>=BTreeMap::new();
 nodes.insert("context".into(),node("context","ObservationContext",json!({"identity":ctx,"session":c.session,"module":c.module,"manifest":c.manifest,"authority":"advisory"})));
 for (batch,raw) in batches{
  let (_,ns,_)=prior::project(raw,batch,&c.module,&c.manifest)?;
  let bid=format!("batch:{batch}");
  nodes.insert(bid.clone(),node(&bid,"ObservationBatch",json!({"digest":batch,"raw":std::str::from_utf8(raw).unwrap()})));
  let eid=format!("context:{batch}");edges.insert(eid.clone(),Edge{id:eid,from:"context".into(),to:bid.clone(),kind:"RETAINS".into(),weight:1.0});
  for n in ns.nodes.values().filter(|n|n.labels.contains("ShadowObservation")){
   let r=&n.properties["record"];let ticket=r["ticket"].as_u64().unwrap();
   if let Some(old)=records.get(&ticket){need(old==r,"conflicting transaction identity")?;}else{records.insert(ticket,r.clone());}
   need(records.len()<=MAX_UNIQUE,"transaction capacity")?;
   let rid=format!("transaction:{ticket}");let eid=format!("contains:{batch}:{ticket}");
   edges.insert(eid.clone(),Edge{id:eid,from:bid.clone(),to:rid,kind:"CONTAINS".into(),weight:1.0});
  }
 }
 let mut totals=Totals{batches:batches.len(),unique:records.len(),committed:0,aborted:0,elapsed_us:0};let mut revision=0;
 for (ticket,r) in records{
  let base=r["baseRevision"].as_u64().unwrap();need(base>=revision,"cross-batch revision order")?;
  revision=base;
  if r["outcome"]=="committed"{revision=base+1;totals.committed+=1;}else{totals.aborted+=1;}
  totals.elapsed_us=totals.elapsed_us.checked_add(r["elapsedUs"].as_u64().unwrap()).ok_or_else(||Error::Invalid("cost overflow".into()))?;
  let rid=format!("transaction:{ticket}");nodes.insert(rid.clone(),node(&rid,"TransactionObservation",json!({"context":ctx,"record":r})));
 }
 let ns=Namespace{representation_id:"turing_blood_registry_v1".into(),dimension:1,nodes,edges};ns.validate()?;Ok((ns,totals))
}
fn recover(ns:&Namespace)->Result<BTreeMap<String,Vec<u8>>>{
 let mut out=BTreeMap::new();
 for n in ns.nodes.values().filter(|n|n.labels.contains("ObservationBatch")){
  let pin=n.properties.get("digest").and_then(Value::as_str).ok_or_else(||Error::Invalid("batch digest".into()))?;
  let raw=n.properties.get("raw").and_then(Value::as_str).ok_or_else(||Error::Invalid("batch raw".into()))?;
  need(out.insert(pin.into(),raw.as_bytes().to_vec()).is_none(),"duplicate batch")?;
 }
 Ok(out)
}
pub fn review(db:&Database,c:&Context,pin:&str)->Result<Totals>{
 need(c.identity()?==pin,"context identity")?;
 let ns=db.namespace(&format!("turing_registry_{pin}"))?;
 let (want,totals)=project(c,pin,&recover(ns)?)?;need(same(ns,&want),"registry projection mismatch")?;Ok(totals)
}
pub fn ingest(path:impl AsRef<Path>,c:&Context,pin:&str,raw:&[u8],batch:&str)->Result<(bool,Totals)>{
 need(c.identity()?==pin,"context identity")?;
 prior::project(raw,batch,&c.module,&c.manifest)?;
 let mut db=Database::open(path)?;let name=format!("turing_registry_{pin}");
 let mut batches=if let Some(ns)=db.state.namespaces.get(&name){review(&db,c,pin)?;recover(ns)?}else{BTreeMap::new()};
 if let Some(existing)=batches.get(batch){need(existing==raw,"batch identity conflict")?;return Ok((false,project(c,pin,&batches)?.1));}
 batches.insert(batch.into(),raw.to_vec());let (ns,totals)=project(c,pin,&batches)?;
 db.state.namespaces.insert(name,ns);db.save()?;Ok((true,totals))
}

/// Content commitment for a caller-retained, independently supplied batch inventory.
/// Fixed-width hex identities make concatenation unambiguous. No signature or freshness implied.
pub fn inventory_head(pin:&str,batches:&[String])->Result<String>{
 need(hex(pin)&&batches.len()<=MAX_BATCHES&&batches.iter().all(|b|hex(b)),"head inventory")?;
 let ordered:BTreeSet<_>=batches.iter().collect();need(ordered.len()==batches.len(),"duplicate head inventory")?;
 let mut bytes=format!("turing/blood/registry-head/v1:{pin}:{:04}:",ordered.len());for b in ordered{bytes.push_str(b)}
 Ok(hash(bytes.as_bytes()))
}
fn head(pin:&str,batches:&BTreeMap<String,Vec<u8>>)->Result<String>{inventory_head(pin,&batches.keys().cloned().collect::<Vec<_>>())}
fn load_checked(db:&Database,c:&Context,pin:&str)->Result<BTreeMap<String,Vec<u8>>>{
 if let Some(ns)=db.state.namespaces.get(&format!("turing_registry_{pin}")){review(db,c,pin)?;recover(ns)}else{Ok(BTreeMap::new())}
}
/// Review against an external head; a locally consistent but older projection must refuse.
pub fn review_anchored(db:&Database,c:&Context,pin:&str,expected_head:&str)->Result<Totals>{
 need(c.identity()?==pin&&hex(expected_head),"context or head shape")?;
 let batches=load_checked(db,c,pin)?;need(head(pin,&batches)?==expected_head,"external registry head mismatch")?;
 Ok(project(c,pin,&batches)?.1)
}
#[derive(Debug,PartialEq,Eq)]
pub enum Publication{Applied,AlreadyPublished,Unchanged}
/// The external coordinator retains both transition heads before calling. It advances its
/// own durable head only after independent review. This function does not mutate that coordinator.
pub fn ingest_anchored(path:impl AsRef<Path>,c:&Context,pin:&str,raw:&[u8],batch:&str,previous:&str,next:&str)->Result<(Publication,Totals)>{
 need(c.identity()?==pin&&hex(previous)&&hex(next),"context or transition head shape")?;
 prior::project(raw,batch,&c.module,&c.manifest)?;
 let mut db=Database::open(path)?;let mut batches=load_checked(&db,c,pin)?;let current=head(pin,&batches)?;
 if current==next{
  need(batches.get(batch).is_some_and(|b|b==raw),"published head lacks batch")?;
  let totals=project(c,pin,&batches)?.1;
  if previous==next{return Ok((Publication::Unchanged,totals))}
  batches.remove(batch);need(head(pin,&batches)?==previous,"retry predecessor mismatch")?;
  return Ok((Publication::AlreadyPublished,totals));
 }
 need(current==previous&&previous!=next&&!batches.contains_key(batch),"stale or invalid predecessor")?;
 batches.insert(batch.into(),raw.to_vec());need(head(pin,&batches)?==next,"successor head mismatch")?;
 let (ns,totals)=project(c,pin,&batches)?;db.state.namespaces.insert(format!("turing_registry_{pin}"),ns);db.save()?;
 Ok((Publication::Applied,totals))
}

#[path = "turing_blood_atomic.rs"]
pub mod atomic;
