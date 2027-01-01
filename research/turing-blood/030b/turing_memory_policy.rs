// Historical, advisory retention comparison. Never authorizes execution.
use magnitude_strata_knowledge::{Dispatcher,Instruction,NodeValue,Plan,SourcePin,PinnedBinding,SourceValue,Verification,result_cache::ResultCache};
use serde::Deserialize;
use serde_json::json;
use sha2::{Sha256,Digest};
use std::{collections::{BTreeMap,BTreeSet},fs::File,io::Read};
type R<T>=Result<T,Box<dyn std::error::Error>>;
fn hash(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn hex(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn need(ok:bool,s:&str)->R<()>{if ok{Ok(())}else{Err(s.into())}}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input{schema:String,rows:Vec<Arm>,catalog:String,source:String,native_receipt:String,source_authenticated:bool,execution_authorized:bool}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Arm{policy:u64,mode:String,budget:u64,session:u64,reads:u64,transport:u64,decodes:u64,partial:u64,rss:u64,batch:String,report:String,journal:String}
fn plan(width:u16)->Plan{
 let mut instructions=(1..=width*2).map(|id|Instruction::Source{id:id as u32}).collect::<Vec<_>>();
 for i in 0..width{instructions.push(Instruction::Greater{left:i,right:i+width});}
 Plan{instructions,outputs:(width*2..width*3).collect()}
}
fn main()->R<()>{
 let args:Vec<_>=std::env::args().collect();need(args.len()==3,"INPUT SHA256")?;
 let mut raw=vec![];File::open(&args[1])?.take(262145).read_to_end(&mut raw)?;
 need(raw.len()<=262144&&hex(&raw)==args[2],"input pin")?;
 let input:Input=serde_json::from_slice(&raw)?;
 need(input.schema=="turing.retention-measurement.v1"&&!input.source_authenticated&&!input.execution_authorized&&input.rows.len()==40&&pin(&input.catalog)&&pin(&input.source)&&pin(&input.native_receipt),"source contract")?;
 let mut seen=BTreeSet::new();let mut batches=BTreeSet::new();
 for r in &input.rows{
  need([1,2,4,8].contains(&r.policy)&&[1,2].contains(&r.session)&&matches!((r.mode.as_str(),r.budget),("baseline",0)|("encoded",15000|150000)|("decoded",15000|150000))&&seen.insert((r.policy,&r.mode,r.budget,r.session))&&pin(&r.batch)&&batches.insert(&r.batch)&&pin(&r.report)&&pin(&r.journal),"inventory or identity")?;
  need(r.rss>0&&r.rss<=1_000_000_000&&r.partial>=262144&&r.partial<=1_000_000_000&&r.transport<=1_000_000_000&&r.decodes<=100000&&r.reads<=r.decodes,"counter bounds")?;
 }
 for r in input.rows.iter().filter(|r|r.session==1){
  let s=input.rows.iter().find(|s|s.session==2&&s.policy==r.policy&&s.mode==r.mode&&s.budget==r.budget).ok_or("missing matched arm")?;
  need((r.reads,r.transport,r.decodes,r.partial)==(s.reads,s.transport,s.decodes,s.partial),"unmatched deterministic counters")?;
 }
 let p4=plan(4);let p1=plan(1);let c4=ResultCache::new(&p4,8,256)?;let c1=ResultCache::new(&p1,8,256)?;let dispatch=Dispatcher::new(2)?;
 let mut decisions=vec![];let mut counts=BTreeMap::new();let mut comparisons=0u64;let corpus_rss=input.rows.iter().map(|r|r.rss).max().unwrap();
 for policy in [1,2,4,8]{for transport in [50000,100000,150000,250000]{for decodes in [10,30,60,120]{for partial in [300000,400000,500000]{for cache in [0,15000,150000]{for rss in [64*1048576,80*1048576]{
  let limits=[transport,decodes,partial,cache,rss];let arms:Vec<_>=input.rows.iter().filter(|r|r.policy==policy).collect();
  let ctx=hash(format!("turing/memory-policy/v1:{}:{policy}:{limits:?}",args[2]).as_bytes());let mut fail=vec![vec![];arms.len()];
  for (offset,width,plan,rc) in [(0usize,4usize,&p4,&c4),(4,1,&p1,&c1)]{
   let mut bindings=vec![];let mut values=vec![];let mut expected=vec![];
   for r in &arms{
    let actual=[r.transport,r.decodes,r.partial,r.budget,r.rss];let mut b=PinnedBinding::new();let mut val=BTreeMap::new();
    for (i,n) in actual[offset..offset+width].iter().chain(limits[offset..offset+width].iter()).enumerate(){
     let id=(i+1)as u32;let value=SourceValue::Integer(*n as i64);
     b.insert(id,SourcePin{query_identity:hash(format!("turing/memory/{}/{offset}/{id}",r.batch).as_bytes()),version:1,snapshot_id:hash(&raw),evidence_receipt:hash(format!("{}:{}:{}:{offset}:{id}:{n}",r.batch,r.report,r.journal).as_bytes()),value});val.insert(id,value);
    }
    bindings.push(b);values.push(val);expected.push((offset..offset+width).map(|i|actual[i]>limits[i]).collect::<Vec<_>>());
   }
   let result=dispatch.dispatch_pinned(plan,&bindings,None)?;let miss=rc.evaluate(ctx,&values)?;need(!miss.reused&&miss.receipt.verification==Verification::DualEvaluation&&miss.receipt.results==result.execution.results,"dual evaluation")?;
   let hit=rc.evaluate(ctx,&values)?;need(hit.reused&&hit.receipt.results==result.execution.results,"cache parity")?;
   for (i,(r,e)) in result.execution.results.iter().zip(expected).enumerate(){for j in 0..width{need(r[2*width+j]==NodeValue::Boolean(e[j]),"comparison parity")?;if e[j]{fail[i].push(offset+j)}}comparisons+=width as u64;}
  }
  let mut checks=vec![];let mut eligible=vec![];let mut conservative=vec![];
  for (i,r) in arms.iter().enumerate().filter(|(_,r)|r.session==1){
   let j=arms.iter().position(|s|s.session==2&&s.mode==r.mode&&s.budget==r.budget).unwrap();
   let s=arms[j];let mut f=fail[i].clone();f.extend_from_slice(&fail[j]);f.sort();f.dedup();
   let rank=(r.transport,r.decodes,r.partial,r.budget,r.mode.as_str());
   if f.is_empty(){eligible.push((rank,*r));if corpus_rss<=rss{conservative.push((rank,*r));}}
   checks.push(json!({"mode":r.mode,"budget":r.budget,"failed":f,"rss_max":r.rss.max(s.rss)}));
  }
  let choose=|a:&mut Vec<((u64,u64,u64,u64,&str),&Arm)>|{a.sort_by(|x,y|x.0.cmp(&y.0));a.first().map(|(_,r)|format!("{}:{}",r.mode,r.budget)).unwrap_or("hold".into())};
  let selected=choose(&mut eligible);let old=choose(&mut conservative);
  *counts.entry(selected.clone()).or_insert(0)+=1;
  decisions.push(json!({"policy":policy,"limits":limits,"review":selected,"corpus_envelope_review":old,"checks":checks,"execution_authorized":false}));
 }}}}}}
 println!("{}",json!({"schema":"turing.native-memory-policy.v1","input_sha256":args[2],"decisions":decisions,"counts":counts,"comparisons":comparisons,"cache_hits":c4.stats()?.hits+c1.stats()?.hits,"corpus_rss":corpus_rss,"source_authenticated":false,"execution_authorized":false,"admission":"HOLD"}));Ok(())
}
