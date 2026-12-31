// Bounded review bridge, historical cost only; no production admission.
use magnitude_strata_knowledge::{turing_portfolio_advice as portfolio,Dispatcher,Plan,Instruction,SourcePin,SourceValue,PinnedBinding,NodeValue,Verification,result_cache::ResultCache};
use sensorgraft::{Database,turing_blood_registry::atomic::append::{self as a,coordinator as co,cost}};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest,Sha256};
use std::{fs,io::Read,path::PathBuf,collections::{BTreeMap,BTreeSet}};
type R<T>=Result<T,Box<dyn std::error::Error>>;
fn hash(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn hex(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn need(ok:bool,s:&str)->R<()>{if ok{Ok(())}else{Err(s.into())}}
fn bytes(p:&std::path::Path,n:usize)->R<Vec<u8>>{let mut b=Vec::new();fs::File::open(p)?.take(n as u64+1).read_to_end(&mut b)?;need(b.len()<=n,"file bound")?;Ok(b)}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct History{source:String,partition:String,source_pin:String,partition_pin:String}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Row{id:String,dir:String,session:String,trace:String,mode:String,process:u64,module:String,manifest:String,history:[History;2],heads:[String;3],source_batch:String,elapsed_us:u64,work_us:u64,transport:u64,peak:u64,ready:u64,joined:u64,unused_bytes:u64,prefetch:u64,misses:u64}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Index{schema:String,rows:Vec<Row>,execution_authorized:bool,source_authenticated:bool}
fn main()->R<()>{
 let args:Vec<_>=std::env::args().collect();need(args.len()==5,"publish|review ROOT INDEX_PIN GRAPH")?;
 let root=PathBuf::from(&args[2]);let graph=PathBuf::from(&args[4]);let publish=args[1]=="publish";need(publish||args[1]=="review","operation")?;
 let raw=bytes(&root.join("index.json"),262144)?;need(hex(&raw)==args[3],"external index pin")?;
 let index:Index=serde_json::from_slice(&raw)?;need(index.schema=="turing.holdout-coordinated.v1"&&!index.execution_authorized&&!index.source_authenticated&&index.rows.len()==24,"index contract")?;
 let rows=&index.rows;let mut seen=BTreeSet::new();
 for (i,r) in rows.iter().enumerate(){need(r.id==format!("arm-{i:02}")&&r.dir==i.to_string()&&["holdout-a","holdout-b","long-run","turnback"].contains(&r.trace.as_str())&&["demand","predict","confidence"].contains(&r.mode.as_str())&&[1,2].contains(&r.process)&&seen.insert((&r.trace,&r.mode,r.process))&&r.peak<=100000&&r.work_us<=1_000_000_000&&r.transport<=1_000_000_000&&r.unused_bytes<=r.transport&&r.ready+r.joined<=r.prefetch&&r.misses<=38,"row inventory or counter bounds")?;
  need(r.history[0].source=="source-0.json"&&r.history[1].source=="source-1.json"&&r.history[0].partition=="partition-0.json"&&r.history[1].partition=="partition-1.json"&&r.history[1].source_pin==r.source_batch,"history source identity")?;
  let desc=bytes(&root.join("scopes").join(&r.dir).join("descriptor.json"),8192)?;need(hex(&desc)==r.session,"context descriptor pin")?;
 }
 let manifests:Vec<_>=rows.iter().map(|r|vec![r.manifest.clone()]).collect();
 let scopes:Vec<_>=rows.iter().zip(&manifests).map(|(r,m)|a::Scope{session:&r.session,module:&r.module,manifests:m}).collect();
 let files:Vec<Vec<_>>=rows.iter().map(|r|{let d=root.join("scopes").join(&r.dir);r.history.iter().map(|h|Ok((bytes(&d.join(&h.source),524288)?,bytes(&d.join(&h.partition),524288)?))).collect::<R<Vec<_>>>()}).collect::<R<Vec<_>>>()?;
 let histories:Vec<Vec<_>>=rows.iter().zip(&files).map(|(r,f)|r.history.iter().zip(f).map(|(h,(s,p))|a::Input{source:s,partition:p,source_pin:&h.source_pin,partition_pin:&h.partition_pin}).collect()).collect();
 if publish{need(!graph.exists(),"fresh disposable graph required")?;}
 let mut replays=0;
 for (i,r) in rows.iter().enumerate(){
  let s=&scopes[i];let h=&histories[i];let d=root.join("scopes").join(&r.dir);
  for j in 0..=2{need(a::head(s,&h[..j])?==r.heads[j],"external history head")?}
  if publish{
   co::initialize(&d,&graph,s)?;
   for j in 0..2{let v=&h[j];let t=co::append(&d,&graph,s,a::Input{..*v},|_|{})?;need(t.unique==[21,39][j],"append unique count")?;}
   let before=fs::read(&graph)?;let state=fs::read(d.join("append.json"))?;
   let t=co::append(&d,&graph,s,a::Input{..h[0]},|_|{})?;need(t.unique==39&&fs::read(&graph)?==before&&fs::read(d.join("append.json"))?==state,"historical retry mutation")?;replays+=1;
  }
  let t=co::review(&d,&graph,s)?;need(t.snapshots==2&&t.contexts==1&&t.unique==39&&t.committed==39&&t.aborted==0&&t.elapsed_us==r.elapsed_us&&t.reported_dropped_high_water==0,"coordinator aggregate")?;
 }
 let db=Database::open(&graph)?;let before=fs::read(&graph)?;
 let policies:Vec<_>=rows.iter().map(|r|cost::Policy{manifest:r.manifest.clone(),requested_comparisons:10,budget_us:5000,minimum_samples:30}).collect();
 let receipts=rows.iter().enumerate().map(|(i,r)|cost::assess(&db,&scopes[i],&histories[i],&r.heads[2],&policies[i])).collect::<sensorgraft::Result<Vec<_>>>()?;
 let pins=receipts.iter().map(cost::identity).collect::<sensorgraft::Result<Vec<_>>>()?;
 let mut groups=vec![];let mut choices=BTreeMap::new();let mut controls=0;
 // Actual native computation: compare candidate and demand cost, traffic, waste, and readiness
 // independently per historical session. Require both sessions; no timing authority.
 let plan=Plan{instructions:vec![Instruction::Source{id:1},Instruction::Source{id:2},Instruction::Source{id:3},Instruction::Source{id:4},Instruction::Source{id:5},Instruction::Source{id:6},Instruction::Source{id:7},Instruction::Source{id:8},Instruction::Greater{left:0,right:1},Instruction::Greater{left:2,right:3},Instruction::Greater{left:4,right:5},Instruction::Greater{left:6,right:7}],outputs:vec![8,9,10,11]};
 let dispatch=Dispatcher::new(2)?;let cache=ResultCache::new(&plan,8,256)?;let mut compared=0;
 for trace in ["holdout-a","holdout-b","long-run","turnback"]{
  let indices:Vec<_>=rows.iter().enumerate().filter(|(_,r)|r.trace==trace).map(|(i,_)|i).collect();
  let candidates:Vec<_>=indices.iter().map(|&i|portfolio::Candidate{id:&rows[i].id,scope:&scopes[i],history:&histories[i],head:&rows[i].heads[2],policy:&policies[i],receipt:&receipts[i],receipt_pin:&pins[i]}).collect();
  let budget=2_000_000;let request=portfolio::request_identity(&candidates,budget)?;let bound=portfolio::plan_bound(&db,&candidates,budget,&request)?;let result=portfolio::bound_identity(&bound)?;portfolio::verify_bound(&db,&candidates,budget,&request,&bound,&result)?;
  need(portfolio::plan_bound(&db,&candidates[..5],budget,&request).is_err()&&portfolio::plan_bound(&db,&candidates,budget+1,&request).is_err(),"request controls")?;controls+=2;
  let mut tests=vec![];let mut values=vec![];let mut expected=vec![];let mut ids=vec![];
  for &i in &indices{let r=&rows[i];if r.mode=="demand"{continue}let d=rows.iter().find(|d|d.trace==trace&&d.mode=="demand"&&d.process==r.process).unwrap();
   let x=[r.work_us,d.work_us,r.transport,d.transport,r.unused_bytes,0,1,r.ready];
   let mut b=PinnedBinding::new();let mut v=BTreeMap::new();
   for(j,n)in x.iter().enumerate(){let id=(j+1)as u32;let value=SourceValue::Integer(*n as i64);b.insert(id,SourcePin{query_identity:hash(format!("turing/holdout/{}/{id}",r.session).as_bytes()),version:1,snapshot_id:hash(&raw),evidence_receipt:hash(format!("{}:{}:{id}:{n}",pins[i],r.heads[2]).as_bytes()),value});v.insert(id,value);}
   tests.push(b);values.push(v);expected.push([x[0]>x[1],x[2]>x[3],x[4]>x[5],x[6]>x[7]]);ids.push(i);
  }
  let key=hash(format!("turing/holdout-review/v1:{}:{trace}:{request}",args[3]).as_bytes());let full=dispatch.dispatch_pinned(&plan,&tests,None)?;let miss=cache.evaluate(key,&values)?;need(!miss.reused&&miss.receipt.verification==Verification::DualEvaluation&&miss.receipt.results==full.execution.results,"dual evaluation")?;let hit=cache.evaluate(key,&values)?;need(hit.reused&&hit.receipt.results==full.execution.results,"cache parity")?;
  let mut qualified=vec![];
  for(j,&i)in ids.iter().enumerate(){let r=&rows[i];for k in 0..4{need(full.execution.results[j][8+k]==NodeValue::Boolean(expected[j][k]),"arithmetic parity")?}compared+=full.execution.results[j].len();
   let d=rows.iter().find(|d|d.trace==trace&&d.mode=="demand"&&d.process==r.process).unwrap();
   let ok=!expected[j].iter().any(|v|*v)&&r.work_us<d.work_us&&r.misses==0&&receipts[i].advisory==cost::Advisory::Review;
   qualified.push(json!({"id":r.id,"mode":r.mode,"process":r.process,"checks":expected[j],"eligible":ok}));
  }
  let demand_ok=indices.iter().filter(|&&i|rows[i].mode=="demand").all(|&i|receipts[i].advisory==cost::Advisory::Review&&rows[i].misses==0);
  let hold=indices.iter().any(|&i|receipts[i].advisory==cost::Advisory::Hold);
  let mut selected="hold";if !hold&&demand_ok{selected="demand";for mode in ["confidence","predict"]{if qualified.iter().filter(|q|q["mode"]==mode).all(|q|q["eligible"]==true){selected=mode;break}}}
  *choices.entry(selected).or_insert(0)+=1;
  groups.push(json!({"trace":trace,"bound":bound,"result_identity":result,"request_raw":String::from_utf8(portfolio::request_bytes(&candidates,budget)?)?,"result_raw":serde_json::to_string(&bound)?,"checks":qualified,"review_strategy":selected,"execution_authorized":false}));
 }
 need(fs::read(&graph)?==before,"read-only graph changed")?;
 let detailed:Vec<_>=rows.iter().enumerate().map(|(i,r)|json!({"id":r.id,"receipt":receipts[i],"identity":pins[i]})).collect();
 println!("{}",json!({"schema":"turing.coordinated-holdout-review.v1","index_sha256":args[3],"contexts":24,"snapshots":48,"supplied_records":1440,"unique_records":936,"historical_retries":replays,"receipts":detailed,"groups":groups,"choices":choices,"node_comparisons":compared,"cache_hits":cache.stats()?.hits,"request_controls":controls,"graph_sha256":hex(&before),"source_authenticated":false,"execution_authorized":false,"admission":"HOLD"}));Ok(())
}
