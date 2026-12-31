//! Research-only anchored multi-context append. Caller retains the entire bounded inventory.
use super::*;
const MAX_HISTORY:usize=16;
pub struct Input<'a>{pub source:&'a [u8],pub partition:&'a [u8],pub source_pin:&'a str,pub partition_pin:&'a str}
pub struct Scope<'a>{pub session:&'a str,pub module:&'a str,pub manifests:&'a [String]}
#[derive(Debug,PartialEq,Eq)]
pub struct Totals{pub snapshots:usize,pub contexts:usize,pub unique:usize,pub committed:u64,pub aborted:u64,pub elapsed_us:u64,pub reported_dropped_high_water:u64}
fn names(s:&Scope<'_>)->Result<BTreeMap<String,Context>>{
 need(hex(s.session)&&hex(s.module)&&s.manifests.len()<=64,"scope pins")?;
 let mut out=BTreeMap::new();for m in s.manifests{let c=Context{session:s.session.into(),module:s.module.into(),manifest:m.clone()};let k=format!("turing_registry_{}",c.identity()?);need(out.insert(k,c).is_none(),"duplicate scope manifest")?;}Ok(out)
}
fn marker(s:&Scope<'_>)->String{format!("turing_partition_{}",hash(format!("turing/blood/atomic/v1:{}:{}",s.session,s.module).as_bytes()))}
/// Fixed-width ordered inventory commitment. Appending changes the head even if all records overlap.
pub fn head(s:&Scope<'_>,history:&[Input<'_>])->Result<String>{
 names(s)?;need(history.len()<=MAX_HISTORY,"history capacity")?;
 let mut text=format!("turing/blood/append/v1:{}:{}:{:04}:",s.session,s.module,s.manifests.len());let sorted:BTreeSet<_>=s.manifests.iter().collect();for m in sorted{text.push_str(m)}text.push_str(&format!(":{:04}:",history.len()));
 let mut seen=BTreeSet::new();for h in history{need(hex(h.source_pin)&&hex(h.partition_pin)&&seen.insert(h.source_pin),"history identity or duplicate")?;text.push_str(h.source_pin);text.push_str(h.partition_pin)}Ok(hash(text.as_bytes()))
}
fn build(s:&Scope<'_>,history:&[Input<'_>])->Result<(BTreeMap<String,Namespace>,Totals)>{
 let expected=head(s,history)?;let names=names(s)?;let mut batches:BTreeMap<String,BTreeMap<String,Vec<u8>>>=BTreeMap::new();let mut records:BTreeMap<u64,Value>=BTreeMap::new();let mut inventory=Vec::new();let mut high=0;
 for h in history{
  let p=Pins{session:s.session,module:s.module,source:h.source_pin,partition:h.partition_pin,manifests:s.manifests};let (mut namespaces,t)=reconstruct(h.source,h.partition,&p)?;namespaces.remove(&marker(s));need(t.dropped>=high,"source drop counter regressed")?;high=t.dropped;
  for (name,ns) in namespaces{need(names.contains_key(&name),"unexpected context")?;let dest=batches.entry(name).or_default();for (pin,raw) in recover(&ns)?{if let Some(old)=dest.insert(pin,raw.clone()){need(old==raw,"batch conflict")?;}}
   for n in ns.nodes.values().filter(|n|n.labels.contains("TransactionObservation")){let v=n.properties.get("record").ok_or_else(||Error::Invalid("record".into()))?;let ticket=integer(v,"ticket")?;if let Some(old)=records.insert(ticket,v.clone()){need(old==*v,"global transaction conflict")?;}}
  }
  inventory.push(json!({"sourceDigest":h.source_pin,"partitionDigest":h.partition_pin,"source":std::str::from_utf8(h.source).unwrap(),"partition":std::str::from_utf8(h.partition).unwrap()}));
 }
 let mut out=BTreeMap::new();let mut totals=Totals{snapshots:history.len(),contexts:batches.len(),unique:records.len(),committed:0,aborted:0,elapsed_us:0,reported_dropped_high_water:high};let mut rev=0;
 for v in records.values(){let base=integer(v,"baseRevision")?;need(base>=rev,"global revision order")?;rev=base;if v["outcome"]=="committed"{totals.committed+=1;rev+=1}else{totals.aborted+=1}totals.elapsed_us=totals.elapsed_us.checked_add(integer(v,"elapsedUs")?).ok_or_else(||Error::Invalid("cost overflow".into()))?;}
 let mut heads=BTreeMap::new();let mut per_unique=0;
 for (name,bs) in batches{let c=&names[&name];let pin=c.identity()?;let (ns,t)=project(c,&pin,&bs)?;per_unique+=t.unique;heads.insert(pin.clone(),super::super::head(&pin,&bs)?);out.insert(name,ns);}
 need(per_unique==totals.unique,"cross-context duplicate accounting")?;
 if !history.is_empty(){let props=json!({"session":s.session,"module":s.module,"head":expected,"inventory":inventory,"heads":heads,"authority":"advisory"});let ns=Namespace{representation_id:"turing_blood_append_v1".into(),dimension:1,nodes:BTreeMap::from([("partition".into(),node("partition","PartitionPublication",props))]),edges:BTreeMap::new()};ns.validate()?;out.insert(marker(s),ns);}
 Ok((out,totals))
}
fn exact_scope(db:&Database,s:&Scope<'_>,want:&BTreeMap<String,Namespace>)->Result<bool>{
 let known=names(s)?;let m=marker(s);
 if !all_match(db,want){return Ok(false)}
 for (name,ns) in &db.state.namespaces{let scoped=known.contains_key(name)||name==&m||ns.nodes.get("context").is_some_and(|n|n.properties.get("session").and_then(Value::as_str)==Some(s.session)&&n.properties.get("module").and_then(Value::as_str)==Some(s.module));if scoped&&!want.contains_key(name){return Ok(false)}}Ok(true)
}
#[derive(Debug,PartialEq,Eq)]pub enum Publication{Applied,AlreadyPublished}
pub fn publish(path:impl AsRef<Path>,s:&Scope<'_>,history:&[Input<'_>],previous:&str,next:&str)->Result<(Publication,Totals)>{
 need(!history.is_empty()&&head(s,history)?==next&&head(s,&history[..history.len()-1])?==previous,"transition pins")?;
 let (old,_)=build(s,&history[..history.len()-1])?;let (want,t)=build(s,history)?;let mut db=Database::open(path)?;
 if exact_scope(&db,s,&want)?{return Ok((Publication::AlreadyPublished,t))}
 need(exact_scope(&db,s,&old)?,"stale or inconsistent predecessor")?;
 db.state.namespaces.extend(want);db.save()?;Ok((Publication::Applied,t))
}
pub fn review(db:&Database,s:&Scope<'_>,history:&[Input<'_>],expected:&str)->Result<Totals>{need(head(s,history)?==expected,"external head mismatch")?;let(want,t)=build(s,history)?;need(exact_scope(db,s,&want)?,"retained scope mismatch")?;Ok(t)}

#[path = "turing_blood_append_coordinator.rs"]
pub mod coordinator;

#[path = "turing_blood_cost.rs"]
pub mod cost;
