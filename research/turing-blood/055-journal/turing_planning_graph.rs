//! Research-only exact graph projection of externally pinned historical planning receipts.
use crate::{turing_planning_consumer as c,turing_reservation_review as d};
use sensorgraft::{Database,model::{Namespace,Node,Edge}};
use serde::{Serialize,Deserialize};
use serde_json::{Value,json};
use std::collections::{BTreeMap,BTreeSet};
type R<T>=Result<T,String>;
pub const NS:&str="turing_planning_history";
const REP:&str="turing_planning_history_v1";
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
pub struct Binding{pub request:String,pub report:String,pub receipt:String}
#[derive(Clone,Debug)]
pub struct Input{pub request_raw:String,pub report_raw:String}
#[derive(Debug,Serialize,PartialEq,Eq)]
pub struct Review{pub schema:String,pub reconciliation:String,pub receipts:Vec<String>,pub graph:String,pub nodes:usize,pub edges:usize,pub admission:String,pub capacity_assessed:bool,pub capacity_reserved:bool,pub execution_authorized:bool,pub dispatch_created:bool,pub verdict_reuse_authorized:bool}
impl Review{pub fn identity(&self)->R<String>{d::digest("turing/planning-graph-review/v1",self)}}
fn node(id:&str,label:&str,props:Value)->Node{Node{id:id.into(),labels:BTreeSet::from([label.into()]),properties:props.as_object().unwrap().iter().map(|(k,v)|(k.clone(),v.clone())).collect(),embedding:vec![0.0]}}
fn add(ns:&mut Namespace,id:&str,from:&str,to:&str,kind:&str){ns.edges.insert(id.into(),Edge{id:id.into(),from:from.into(),to:to.into(),kind:kind.into(),weight:1.0});}
fn inv(pins:&[Binding],reconciliation:&str)->R<()>{
 need(pin(reconciliation)&&pins.len()==3,"fixed historical inventory")?;
 let mut req=BTreeSet::new();let mut rep=BTreeSet::new();let mut out=BTreeSet::new();
 for x in pins{need(pin(&x.request)&&pin(&x.report)&&pin(&x.receipt)&&req.insert(&x.request)&&rep.insert(&x.report)&&out.insert(&x.receipt),"duplicate or malformed binding")?;}Ok(())
}
pub fn project(ctx:&c::Context,reconciliation:&str,pins:&[Binding],inputs:&[Input])->R<(Namespace,Review)>{
 inv(pins,reconciliation)?;need(inputs.len()==pins.len(),"input inventory")?;
 let mut ns=Namespace{representation_id:REP.into(),dimension:1,nodes:BTreeMap::new(),edges:BTreeMap::new()};
 ns.nodes.insert("root".into(),node("root","HistoricalPlanningContext",json!({"reconciliation":reconciliation,"admission":"HOLD","execution_authorized":false,"capacity_reserved":false,"source_authenticated":false,"verdict_reuse_authorized":false})));
 for (i,(b,v)) in pins.iter().zip(inputs).enumerate(){
  let r=c::consume(ctx,&v.request_raw,&b.request,&v.report_raw,&b.report)?;
  need(r.identity()?==b.receipt&&r.reconciliation==reconciliation&&r.historical_correspondence&&r.admission=="HOLD"&&!r.capacity_assessed&&!r.capacity_reserved&&!r.execution_authorized&&!r.dispatch_created&&!r.verdict_reuse_authorized,"consumption receipt contract")?;
  let q=format!("request_{i}");let p=format!("report_{i}");let o=format!("receipt_{i}");
  ns.nodes.insert(q.clone(),node(&q,"HistoricalPlanningRequest",json!({"identity":b.request,"raw":v.request_raw})));
  ns.nodes.insert(p.clone(),node(&p,"HistoricalPlanningReport",json!({"identity":b.report,"raw":v.report_raw})));
  ns.nodes.insert(o.clone(),node(&o,"HistoricalPlanningConsumption",json!({"identity":b.receipt,"raw":serde_json::to_string(&r).map_err(|e|e.to_string())?,"admission":"HOLD","execution_authorized":false,"dispatch_created":false})));
  add(&mut ns,&format!("context_{i}"),"root",&o,"HAS_CONSUMPTION");
  add(&mut ns,&format!("request_{i}"),&o,&q,"CONSUMES_REQUEST");
  add(&mut ns,&format!("report_{i}"),&o,&p,"CONSUMES_REPORT");
  add(&mut ns,&format!("binding_{i}"),&p,&q,"REPORTS_REQUEST");
 }
 ns.validate().map_err(|e|e.to_string())?;
 let g=d::digest("turing/planning-graph-projection/v1",&ns)?;
 let r=Review{schema:"turing.planning-graph-review.v1".into(),reconciliation:reconciliation.into(),receipts:pins.iter().map(|p|p.receipt.clone()).collect(),graph:g,nodes:ns.nodes.len(),edges:ns.edges.len(),admission:"HOLD".into(),capacity_assessed:false,capacity_reserved:false,execution_authorized:false,dispatch_created:false,verdict_reuse_authorized:false};Ok((ns,r))
}
pub fn review(db:&Database,ctx:&c::Context,reconciliation:&str,pins:&[Binding],expected_graph:&str)->R<Review>{
 let ns=db.namespace(NS).map_err(|e|e.to_string())?;
 review_namespace(ns,ctx,reconciliation,pins,expected_graph)
}
pub fn review_namespace(ns:&Namespace,ctx:&c::Context,reconciliation:&str,pins:&[Binding],expected_graph:&str)->R<Review>{
 inv(pins,reconciliation)?;need(pin(expected_graph),"external graph pin")?;
 need(ns.nodes.len()==10&&ns.edges.len()==12&&ns.dimension==1&&ns.representation_id==REP,"graph shape")?;
 let raw=|id:&str|->R<String>{let v=ns.nodes.get(id).and_then(|n|n.properties.get("raw")).and_then(Value::as_str).ok_or("missing raw")?;need(v.len()<=16384,"raw bound")?;Ok(v.into())};
 let mut inputs=vec![];for i in 0..pins.len(){inputs.push(Input{request_raw:raw(&format!("request_{i}"))?,report_raw:raw(&format!("report_{i}"))?});}
 let (want,r)=project(ctx,reconciliation,pins,&inputs)?;
 need(r.graph==expected_graph&&ns.nodes==want.nodes&&ns.edges==want.edges,"graph commitment or projection mismatch")?;Ok(r)
}
