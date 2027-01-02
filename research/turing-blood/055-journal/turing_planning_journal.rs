//! Exact caller-pinned historical graph journal review; no scheduling authority.
use crate::{turing_planning_consumer as c,turing_planning_graph as g,turing_reservation_review as d};
use sensorgraft::journal::{JournalDatabase,JournalRevisionAnchor};
use serde::Serialize;
use std::path::Path;
type R<T>=Result<T,String>;
#[derive(Debug,Serialize,PartialEq,Eq)]
pub struct Review{pub schema:String,pub graph_review:String,pub graph:String,pub reconciliation:String,pub anchor:JournalRevisionAnchor,pub admission:String,pub execution_authorized:bool,pub capacity_reserved:bool,pub dispatch_created:bool,pub verdict_reuse_authorized:bool}
impl Review{pub fn identity(&self)->R<String>{d::digest("turing/planning-journal-review/v1",self)}}
pub fn review(path:&Path,ctx:&c::Context,reconciliation:&str,pins:&[g::Binding],expected_graph:&str,expected_anchor:&JournalRevisionAnchor)->R<Review>{
 if expected_anchor.revision!=2||expected_anchor.prefix_len>262144{return Err("bounded historical anchor required".into())}
 // Bound the fixture before calling the general-purpose replay API.
 if std::fs::metadata(path).map_err(|e|e.to_string())?.len()!=expected_anchor.prefix_len{return Err("exact journal length required".into())}
 let (db,anchor)=JournalDatabase::open_consistent_anchored(path,Some(expected_anchor)).map_err(|e|e.to_string())?;
 if anchor!=*expected_anchor||db.revision()!=2{return Err("exact journal head required".into())}
 let ns=db.namespace(g::NS).map_err(|e|e.to_string())?;
 let r=g::review_namespace(ns,ctx,reconciliation,pins,expected_graph)?;
 Ok(Review{schema:"turing.planning-journal-review.v1".into(),graph_review:r.identity()?,graph:r.graph,reconciliation:reconciliation.into(),anchor,admission:"HOLD".into(),execution_authorized:false,capacity_reserved:false,dispatch_created:false,verdict_reuse_authorized:false})
}
