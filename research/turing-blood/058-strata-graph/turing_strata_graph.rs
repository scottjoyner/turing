//! Historical Strata receipt graph, reconstructed through native review. No admission.
use crate::{turing_strata_history as t,turing_seismic_history as h,turing_reservation_review as d};
use sensorgraft::model::{Namespace,Node,Edge};
use serde::{Serialize,Deserialize};
use serde_json::{Value,json};
use std::collections::{BTreeMap,BTreeSet};
type R<T>=Result<T,String>;
pub const NS:&str="turing_strata_history";
const REP:&str="turing_strata_history_v1";
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Binding{pub mask:u8,pub request:String,pub receipt:String,pub seismic_request:String,pub seismic_receipt:String}
#[derive(Clone,Debug)]
pub struct Input{pub request_raw:String,pub seismic_raw:String,pub seismic_receipt_raw:String}
#[derive(Debug,Serialize,PartialEq,Eq)]
pub struct Review{pub schema:String,pub journal_review:String,pub reconciliation:String,pub source_graph:String,pub graph:String,pub receipts:Vec<String>,pub nodes:usize,pub edges:usize,pub admission:String,pub execution_authorized:bool,pub capacity_reserved:bool,pub dispatch_created:bool,pub verdict_reuse_authorized:bool}
impl Review{pub fn identity(&self)->R<String>{d::digest("turing/strata-graph-review/v1",self)}}
fn node(ns:&mut Namespace,id:&str,label:&str,props:Value){ns.nodes.insert(id.into(),Node{id:id.into(),labels:BTreeSet::from([label.into()]),properties:props.as_object().unwrap().iter().map(|(k,v)|(k.clone(),v.clone())).collect(),embedding:vec![0.0]});}
fn edge(ns:&mut Namespace,id:&str,from:&str,to:&str,kind:&str){ns.edges.insert(id.into(),Edge{id:id.into(),from:from.into(),to:to.into(),kind:kind.into(),weight:1.0});}
fn inventory(pins:&[Binding])->R<()>{
 need(pins.len()==7&&pins.iter().map(|b|b.mask).eq(1..=7),"exact subset inventory")?;
 for vals in [pins.iter().map(|b|&b.request).collect::<Vec<_>>(),pins.iter().map(|b|&b.receipt).collect(),pins.iter().map(|b|&b.seismic_request).collect(),pins.iter().map(|b|&b.seismic_receipt).collect()]{
  need(vals.iter().all(|v|pin(v))&&vals.iter().collect::<BTreeSet<_>>().len()==7,"distinct external pins")?;
 }Ok(())
}
pub fn project(e:&h::Evidence<'_>,pins:&[Binding],inputs:&[Input])->R<(Namespace,Review)>{
 inventory(pins)?;need(inputs.len()==7&&e.bindings.len()==3,"bounded input inventory")?;
 let mut ns=Namespace{representation_id:REP.into(),dimension:1,nodes:BTreeMap::new(),edges:BTreeMap::new()};
 node(&mut ns,"root","HistoricalStrataContext",json!({"journal_review":e.journal_review,"reconciliation":e.reconciliation,"source_graph":e.graph,"admission":"HOLD","execution_authorized":false}));
 for(i,b)in e.bindings.iter().enumerate(){node(&mut ns,&format!("consumption_{i}"),"HistoricalConsumptionBinding",json!({"request":b.request,"report":b.report,"receipt":b.receipt}));}
 for(b,v)in pins.iter().zip(inputs){
  let r=t::review(h::Evidence{path:e.path,context:e.context,reconciliation:e.reconciliation,bindings:e.bindings,graph:e.graph,anchor:e.anchor,journal_review:e.journal_review},&v.request_raw,&b.request,&v.seismic_raw,&v.seismic_receipt_raw)?;
  let selected:Vec<_>=e.bindings.iter().enumerate().filter(|(i,_)|b.mask&(1<<i)!=0).collect();
  need(r.identity()?==b.receipt&&r.seismic_request==b.seismic_request&&r.seismic_receipt==b.seismic_receipt&&r.reviewed.iter().eq(selected.iter().map(|(_,b)|&b.receipt))&&r.admission=="HOLD"&&!r.execution_authorized&&!r.capacity_reserved&&!r.dispatch_created&&!r.verdict_reuse_authorized&&!r.capacity_assessed,"exact historical receipt")?;
  let m=b.mask;let q=format!("strata_request_{m}");let o=format!("strata_receipt_{m}");let sq=format!("seismic_request_{m}");let so=format!("seismic_receipt_{m}");
  node(&mut ns,&q,"HistoricalStrataRequest",json!({"identity":b.request,"raw":v.request_raw}));
  node(&mut ns,&o,"HistoricalStrataReceipt",json!({"identity":b.receipt,"raw":serde_json::to_string(&r).map_err(|e|e.to_string())?,"admission":"HOLD","execution_authorized":false}));
  node(&mut ns,&sq,"HistoricalSeismicRequest",json!({"identity":b.seismic_request,"raw":v.seismic_raw}));
  node(&mut ns,&so,"HistoricalSeismicReceipt",json!({"identity":b.seismic_receipt,"raw":v.seismic_receipt_raw}));
  for(k,f,t,kind)in [("context","root",o.as_str(),"HAS_REVIEW"),("strata",o.as_str(),q.as_str(),"REVIEWS_REQUEST"),("upstream",o.as_str(),so.as_str(),"USES_SEISMIC"),("request",q.as_str(),sq.as_str(),"REFERENCES_REQUEST"),("seismic",so.as_str(),sq.as_str(),"REVIEWS_REQUEST")]{edge(&mut ns,&format!("{k}_{m}"),f,t,kind);}
  for(i,_)in selected{edge(&mut ns,&format!("selection_{m}_{i}"),&so,&format!("consumption_{i}"),"REVIEWS_CONSUMPTION");}
 }
 ns.validate().map_err(|e|e.to_string())?;
 let graph=d::digest("turing/strata-graph-projection/v1",&ns)?;
 let r=Review{schema:"turing.strata-graph-review.v1".into(),journal_review:e.journal_review.into(),reconciliation:e.reconciliation.into(),source_graph:e.graph.into(),graph,receipts:pins.iter().map(|b|b.receipt.clone()).collect(),nodes:ns.nodes.len(),edges:ns.edges.len(),admission:"HOLD".into(),execution_authorized:false,capacity_reserved:false,dispatch_created:false,verdict_reuse_authorized:false};Ok((ns,r))
}
pub fn review(ns:&Namespace,e:&h::Evidence<'_>,pins:&[Binding],expected_graph:&str)->R<Review>{
 inventory(pins)?;need(pin(expected_graph)&&ns.representation_id==REP&&ns.dimension==1&&ns.nodes.len()==32&&ns.edges.len()==47,"graph shape")?;
 let raw=|id:&str,cap:usize|->R<String>{let s=ns.nodes.get(id).and_then(|n|n.properties.get("raw")).and_then(Value::as_str).ok_or("missing raw")?;need(s.len()<=cap,"raw bound")?;Ok(s.into())};
 let mut inputs=vec![];for b in pins{let m=b.mask;inputs.push(Input{request_raw:raw(&format!("strata_request_{m}"),4096)?,seismic_raw:raw(&format!("seismic_request_{m}"),4096)?,seismic_receipt_raw:raw(&format!("seismic_receipt_{m}"),16384)?});}
 let(want,r)=project(e,pins,&inputs)?;need(r.graph==expected_graph&&ns.nodes==want.nodes&&ns.edges==want.edges,"exact projection mismatch")?;Ok(r)
}
