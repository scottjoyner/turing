//! Bounded, initial multi-context publication; research only.
use super::*;
use serde::{Deserialize,Serialize};
const LIMIT:usize=524288;
const JS_MAX:u64=9007199254740991;
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Subset{manifest:String,module:String,sha256:String,payload:prior::Payload}
#[derive(Serialize,Deserialize,PartialEq,Eq,Debug)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Metrics{committed:u64,aborted:u64,observed_elapsed_us:u64}
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Partition{
 schema:String,authority:String,
 #[serde(rename="sourceDigest")]source_digest:String,
 #[serde(rename="moduleDigest")]module_digest:String,
 #[serde(rename="sourceDropped")]source_dropped:u64,
 #[serde(rename="retainedCount")]retained_count:usize,
 subsets:Vec<Subset>,metrics:Metrics,execution_authorized:bool,safe_to_skip:Vec<String>
}
/// All pins and the session identifier are provided by the caller, not authenticated here.
pub struct Pins<'a>{pub session:&'a str,pub module:&'a str,pub source:&'a str,pub partition:&'a str,pub manifests:&'a [String]}
#[derive(Debug,PartialEq,Eq)]
pub struct Summary{pub contexts:usize,pub retained:usize,pub dropped:u64,pub committed:u64,pub aborted:u64,pub elapsed_us:u64}
fn pinned(raw:&[u8],pin:&str)->Result<()>{need(!raw.is_empty()&&raw.len()<=LIMIT&&raw.is_ascii()&&hex(pin)&&hash(raw)==pin,"atomic payload pin or bound")}
fn integer(v:&Value,k:&str)->Result<u64>{v.get(k).and_then(Value::as_u64).ok_or_else(||Error::Invalid("integer field".into()))}
fn reconstruct(source:&[u8],partition:&[u8],pins:&Pins<'_>)->Result<(BTreeMap<String,Namespace>,Summary)> {
 pinned(source,pins.source)?;pinned(partition,pins.partition)?;
 need(hex(pins.session)&&hex(pins.module)&&pins.manifests.len()<=64&&pins.manifests.iter().all(|x|hex(x)),"context pins")?;
 let allowed:BTreeSet<_>=pins.manifests.iter().collect();need(allowed.len()==pins.manifests.len(),"duplicate manifest pin")?;
 let src:prior::Payload=serde_json::from_slice(source)?;let p:Partition=serde_json::from_slice(partition)?;
 need(serde_json::to_vec(&src)?==source&&serde_json::to_vec(&p)?==partition,"exact ordered encoding")?;
 need(src.schema=="turing.shadow-observations.v1"&&src.authority=="advisory"&&src.dropped<=JS_MAX&&src.records.len()<=64,"source schema or limit")?;
 need(p.schema=="turing.shadow-context-partition.v1"&&p.authority=="advisory"&&p.source_digest==pins.source&&p.module_digest==pins.module&&p.source_dropped==src.dropped&&p.retained_count==src.records.len()&&!p.execution_authorized&&p.safe_to_skip.is_empty()&&p.subsets.len()<=64,"partition header")?;
 let mut by_ticket=BTreeMap::new();let mut projected=BTreeMap::new();let mut heads=BTreeMap::new();let(mut committed,mut aborted,mut elapsed)=(0u64,0u64,0u64);let mut last_manifest="";
 for s in &p.subsets{
  need(s.manifest.as_str()>last_manifest&&allowed.contains(&s.manifest)&&s.module==pins.module&&s.payload.dropped==0&&!s.payload.records.is_empty(),"subset identity or ordering")?;last_manifest=&s.manifest;
  let raw=serde_json::to_vec(&s.payload)?;pinned(&raw,&s.sha256)?;
  let c=Context{session:pins.session.into(),module:pins.module.into(),manifest:s.manifest.clone()};let ctx=c.identity()?;
  let (ns,t)=project(&c,&ctx,&BTreeMap::from([(s.sha256.clone(),raw)]))?;
  committed=committed.checked_add(t.committed).ok_or_else(||Error::Invalid("count overflow".into()))?;aborted=aborted.checked_add(t.aborted).ok_or_else(||Error::Invalid("count overflow".into()))?;elapsed=elapsed.checked_add(t.elapsed_us).ok_or_else(||Error::Invalid("cost overflow".into()))?;
  for r in &s.payload.records{let v=serde_json::to_value(r)?;let ticket=integer(&v,"ticket")?;need(by_ticket.insert(ticket,v).is_none(),"duplicate global ticket")?;}
  heads.insert(ctx.clone(),inventory_head(&ctx,&[s.sha256.clone()])?);projected.insert(format!("turing_registry_{ctx}"),ns);
 }
 need(by_ticket.len()==src.records.len()&&elapsed<=JS_MAX,"retained count or cost")?;
 let(mut ticket,mut revision)=(0,0);
 for r in &src.records{let v=serde_json::to_value(r)?;let t=integer(&v,"ticket")?;let base=integer(&v,"baseRevision")?;need(t>ticket&&base>=revision&&by_ticket.get(&t)==Some(&v),"source record or global ordering")?;ticket=t;revision=if v["outcome"]=="committed"{base+1}else{base};}
 need(p.metrics==Metrics{committed,aborted,observed_elapsed_us:elapsed},"aggregate metrics")?;
 let marker=format!("turing_partition_{}",hash(format!("turing/blood/atomic/v1:{}:{}",pins.session,pins.module).as_bytes()));
 let props=json!({"session":pins.session,"module":pins.module,"sourceDigest":pins.source,"partitionDigest":pins.partition,"source":std::str::from_utf8(source).unwrap(),"partition":std::str::from_utf8(partition).unwrap(),"heads":heads,"authority":"advisory"});
 let ns=Namespace{representation_id:"turing_blood_atomic_v1".into(),dimension:1,nodes:BTreeMap::from([("partition".into(),node("partition","PartitionPublication",props))]),edges:BTreeMap::new()};ns.validate()?;projected.insert(marker,ns);
 Ok((projected,Summary{contexts:p.subsets.len(),retained:src.records.len(),dropped:src.dropped,committed,aborted,elapsed_us:elapsed}))
}
fn all_match(db:&Database,want:&BTreeMap<String,Namespace>)->bool{want.iter().all(|(k,n)|db.state.namespaces.get(k).is_some_and(|got|same(got,n)))}
/// One save for all namespaces plus the parent marker. Initial publication only;
/// no merging with existing registries or per-context coordinator state.
pub fn publish(path:impl AsRef<Path>,source:&[u8],partition:&[u8],pins:&Pins<'_>)->Result<(bool,Summary)>{
 let (want,s)=reconstruct(source,partition,pins)?;let mut db=Database::open(path)?;
 if all_match(&db,&want){return Ok((false,s))}
 need(want.keys().all(|k|!db.state.namespaces.contains_key(k)),"partial or conflicting publication")?;
 db.state.namespaces.extend(want);db.save()?;Ok((true,s))
}
pub fn review(db:&Database,source:&[u8],partition:&[u8],pins:&Pins<'_>)->Result<Summary>{let(want,s)=reconstruct(source,partition,pins)?;need(all_match(db,&want),"atomic projection mismatch")?;Ok(s)}

#[path = "turing_blood_append.rs"]
pub mod append;
