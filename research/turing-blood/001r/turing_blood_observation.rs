//! Research-only, advisory Turing Blood transaction observations.
use crate::{Database, Error, Result, model::{Namespace, Node, Edge}};
use serde::{Deserialize,Serialize};
use serde_json::{Value,json};
use sha2::{Digest,Sha256};
use std::collections::{BTreeMap,BTreeSet};
const LIMIT:usize=262144;
#[derive(Deserialize,Serialize,Debug)]
#[serde(deny_unknown_fields)]
pub(crate) struct Payload{pub(crate) schema:String,pub(crate) authority:String,pub(crate) dropped:u64,pub(crate) records:Vec<Record>}
#[derive(Deserialize,Serialize,Debug)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Record{ticket:u64,base_revision:u64,module_digest:Option<String>,manifest_version:u64,manifest_id:String,external_pin:Option<String>,camera:Camera,policy:Policy,canonical_ids:Vec<String>,candidate_ids:Option<Vec<String>>,comparison:String,elapsed_us:u64,outcome:String,committed_revision:Option<u64>}
#[derive(Deserialize,Serialize,Debug)]
#[serde(deny_unknown_fields)]
struct Camera{x:i64,y:i64,z:i64,yaw:i64}
#[derive(Deserialize,Serialize,Debug)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Policy{max_partitions:u64,max_bytes:u64}
#[derive(Debug,PartialEq,Eq)]
pub struct Summary{pub committed:u64,pub aborted:u64,pub elapsed_us:u64,pub dropped:u64}
fn need(ok:bool,m:&str)->Result<()>{if ok{Ok(())}else{Err(Error::Invalid(m.into()))}}
fn digest(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn hash(raw:&[u8])->String{format!("{:x}",Sha256::digest(raw))}
fn ids(a:&[String])->bool{a.len()<=8&&a.iter().all(|s|!s.is_empty()&&s.len()<=48&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-'))}
fn node(id:&str,label:&str,props:Value)->Node{Node{id:id.into(),labels:BTreeSet::from([label.into()]),properties:props.as_object().unwrap().iter().map(|(k,v)|(k.clone(),v.clone())).collect(),embedding:vec![0.0]}}
fn edge(id:String,from:&str,to:&str,kind:&str)->Edge{Edge{id,from:from.into(),to:to.into(),kind:kind.into(),weight:1.0}}
pub fn project(raw:&[u8],expected:&str,module:&str,manifest:&str)->Result<(String,Namespace,Summary)>{
 need(!raw.is_empty()&&raw.len()<=LIMIT&&raw.is_ascii()&&digest(expected)&&digest(module)&&digest(manifest)&&hash(raw)==expected,"independent pins / byte limit")?;
 let p:Payload=serde_json::from_slice(raw)?;
 need(serde_json::to_vec(&p)?==raw,"exact ordered ASCII integer encoding")?;
 need(p.schema=="turing.shadow-observations.v1"&&p.authority=="advisory"&&p.records.len()<=64,"schema or authority")?;
 let mut nodes=BTreeMap::new();let mut edges=BTreeMap::new();
 let batch=format!("observation-batch:{expected}");
 nodes.insert(batch.clone(),node(&batch,"ObservationBatch",json!({"raw":std::str::from_utf8(raw).unwrap(),"sourceDigest":expected,"dropped":p.dropped,"authority":"advisory"})));
 let mut summary=Summary{committed:0,aborted:0,elapsed_us:0,dropped:p.dropped};let mut prior=0;let mut rev=0;
 for r in &p.records{
  need(r.ticket>prior&&r.ticket<=9007199254740991&&r.base_revision>=rev&&r.base_revision<=9007199254740990&&r.elapsed_us<=9007199254740991,"ticket or revision")?;
  prior=r.ticket;rev=r.base_revision;
  need(r.module_digest.as_deref()==Some(module)&&r.manifest_version==2&&r.manifest_id==manifest&&r.external_pin.as_deref()==Some(manifest),"context pins")?;
  need((-8..=8).contains(&r.camera.x)&&r.camera.y==0&&(-4..=4).contains(&r.camera.z)&&(-3..=3).contains(&r.camera.yaw),"camera")?;
  need((1..=8).contains(&r.policy.max_partitions)&&(12..=1500000).contains(&r.policy.max_bytes),"policy")?;
  need(ids(&r.canonical_ids)&&!r.canonical_ids.is_empty()&&r.canonical_ids.len() as u64<=r.policy.max_partitions&&r.canonical_ids.windows(2).all(|w|w[0]<w[1])&&r.candidate_ids.as_ref().is_none_or(|a|ids(a)),"selection shape")?;
  let equal=r.candidate_ids.as_ref()==Some(&r.canonical_ids);
  need(match r.comparison.as_str(){"match"=>equal,"mismatch"=>!equal,"error"=>r.candidate_ids.is_none(),_=>false},"comparison")?;
  match r.outcome.as_str(){
   "committed"=>{need(r.committed_revision==Some(r.base_revision+1),"commit revision")?;summary.committed+=1;rev=r.base_revision+1;},
   "aborted"=>{need(r.committed_revision.is_none(),"aborted revision")?;summary.aborted+=1;},
   _=>return Err(Error::Invalid("outcome".into()))
  }
  summary.elapsed_us=summary.elapsed_us.checked_add(r.elapsed_us).ok_or_else(||Error::Invalid("elapsed overflow".into()))?;
  let obs=format!("shadow-observation:{expected}:{}",r.ticket);let mid=format!("module:{module}");let wid=format!("manifest:{manifest}");
  nodes.insert(obs.clone(),node(&obs,"ShadowObservation",json!({"record":r})));
  nodes.insert(mid.clone(),node(&mid,"BloodModule",json!({"digest":module})));
  nodes.insert(wid.clone(),node(&wid,"TuringManifest",json!({"digest":manifest})));
  for (i,(a,b,k)) in [(&batch,&obs,"CONTAINS"),(&obs,&mid,"COMPARED_MODULE"),(&obs,&wid,"OBSERVED_MANIFEST")].into_iter().enumerate(){let id=format!("e{}_{}",r.ticket,i);edges.insert(id.clone(),edge(id,a,b,k));}
 }
 let ns=Namespace{representation_id:"turing_blood_advisory_v1".into(),dimension:1,nodes,edges};ns.validate()?;
 Ok((format!("turing_blood_{expected}"),ns,summary))
}
fn same(a:&Namespace,b:&Namespace)->bool{a.representation_id==b.representation_id&&a.dimension==b.dimension&&a.nodes==b.nodes&&a.edges==b.edges}
pub fn ingest(path:impl AsRef<std::path::Path>,raw:&[u8],expected:&str,module:&str,manifest:&str)->Result<(bool,Summary)>{
 let (name,ns,s)=project(raw,expected,module,manifest)?;
 let mut db=Database::open(path)?;
 if let Some(existing)=db.state.namespaces.get(&name){need(same(existing,&ns),"existing projection mismatch")?;return Ok((false,s))}
 db.state.namespaces.insert(name,ns);
 db.save()?;
 Ok((true,s))
}
pub fn review(db:&Database,expected:&str,module:&str,manifest:&str)->Result<Summary>{
 need(digest(expected),"batch pin")?;
 let name=format!("turing_blood_{expected}");let got=db.namespace(&name)?;
 let raw=got.nodes.get(&format!("observation-batch:{expected}")).and_then(|n|n.properties.get("raw")).and_then(Value::as_str).ok_or_else(||Error::Invalid("missing raw".into()))?;
 let (_,want,s)=project(raw.as_bytes(),expected,module,manifest)?;need(same(got,&want),"projection mismatch")?;Ok(s)
}
