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
struct Input{schema:String,rows:Vec<Arm>,sources:Vec<WorldSource>,source_authenticated:bool,execution_authorized:bool}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WorldSource{world:String,input_sha256:String,result_sha256:String,coverage_sha256:String}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Arm{world:String,layout:String,policy:u64,mode:String,session:u64,quality:u64,floor:u64,catalog:String,transport:u64,decodes:u64,partial:u64,rss:u64,batch:String,report:String,journal:String}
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
 need(input.schema=="turing.cross-world-quality.v1"&&!input.source_authenticated&&!input.execution_authorized&&input.rows.len()==128&&input.sources.len()==4,"source contract")?;
 let worlds=["032B","033","033A","034-TWO-DEPTH"];let mut sources=BTreeSet::new();for w in &input.sources{need(worlds.contains(&w.world.as_str())&&sources.insert(w.world.as_str())&&pin(&w.input_sha256)&&pin(&w.result_sha256)&&pin(&w.coverage_sha256),"world sources")?;}
 let mut seen=BTreeSet::new();let mut batches=BTreeSet::new();
 for r in &input.rows{
  need(worlds.contains(&r.world.as_str())&&[1,2,4,8].contains(&r.policy)&&[1,2].contains(&r.session)&&matches!(r.layout.as_str(),"xy"|"xz")&&matches!(r.mode.as_str(),"baseline"|"decoded")&&seen.insert((&r.world,&r.layout,r.policy,&r.mode,r.session))&&pin(&r.catalog)&&pin(&r.batch)&&batches.insert(&r.batch)&&pin(&r.report)&&pin(&r.journal),"inventory or identity")?;
  need(r.rss>0&&r.rss<=1_000_000_000&&r.partial>=262144&&r.partial<=1_000_000_000&&r.transport<=1_000_000_000&&r.decodes<=100000&&r.floor<=r.quality&&r.quality<=10000,"counter bounds")?;
 }
 for r in input.rows.iter().filter(|r|r.session==1){
  let s=input.rows.iter().find(|s|s.session==2&&s.world==r.world&&s.policy==r.policy&&s.mode==r.mode&&s.layout==r.layout).ok_or("missing matched arm")?;
  need((r.transport,r.decodes,r.partial,r.quality,r.floor,&r.catalog)==(s.transport,s.decodes,s.partial,s.quality,s.floor,&s.catalog),"unmatched deterministic counters")?;
 }
 let mut cats=BTreeMap::new();for r in &input.rows{let key=(&r.world,&r.layout);if let Some(old)=cats.insert(key,&r.catalog){need(old==&r.catalog,"mixed catalog")?;}}need(cats.values().collect::<BTreeSet<_>>().len()==8,"distinct catalogs")?;
 let p4=plan(4);let p1=plan(2);let c4=ResultCache::new(&p4,8,1024)?;let c1=ResultCache::new(&p1,8,1024)?;let dispatch=Dispatcher::new(2)?;
 let mut decisions=vec![];let mut counts=BTreeMap::new();let mut comparisons=0u64;
 for policy in [1,2,4,8]{for quality in [1000,3000,6000]{for floor in [0,1000,3000]{for transport in [50000,150000,250000]{for decodes in [16,64]{for partial in [350000,500000]{for rss in [64*1048576,80*1048576]{
  let limits=[transport,decodes,partial,rss,10000-quality,10000-floor];let arms:Vec<_>=input.rows.iter().filter(|r|r.policy==policy).collect();
  let ctx=hash(format!("turing/cross-world-quality/v1:{}:{policy}:{limits:?}",args[2]).as_bytes());
  let mut candidates=vec![];
  for layout in ["xy","xz"]{for mode in ["baseline","decoded"]{
   let group:Vec<_>=arms.iter().filter(|r|r.layout==layout&&r.mode==mode).collect();
   need(group.len()==8,"matched cross-world group")?;
   let mut per_world=BTreeMap::new();let mut worst=[0u64;6];
   for w in worlds {
    let mut wf=BTreeSet::new();
    for r in group.iter().filter(|r|r.world==w){
     let actual=[r.transport,r.decodes,r.partial,r.rss,10000-r.quality,10000-r.floor];
     for j in 0..6{worst[j]=worst[j].max(actual[j]);if actual[j]>limits[j]{wf.insert(j);}}
    }
    per_world.insert(w,wf);
   }
   let group_pin=hash(format!("{}:{policy}:{layout}:{mode}:{}",args[2],group.iter().map(|r|r.batch.as_str()).collect::<Vec<_>>().join(":")).as_bytes());
   candidates.push((layout,mode,worst,per_world,group_pin));
  }}
  let mut failures=vec![BTreeSet::new();4];
  for (offset,width,plan,rc) in [(0usize,4usize,&p4,&c4),(4,2,&p1,&c1)]{
   let mut bindings=vec![];let mut values=vec![];
   for (layout,mode,worst,_,group_pin) in &candidates{
    let mut b=PinnedBinding::new();let mut val=BTreeMap::new();
    for (i,n) in worst[offset..offset+width].iter().chain(limits[offset..offset+width].iter()).enumerate(){
     let id=(i+1)as u32;let value=SourceValue::Integer(*n as i64);
     b.insert(id,SourcePin{query_identity:hash(format!("turing/cross-world-quality/{policy}/{layout}/{mode}/{offset}/{id}").as_bytes()),version:1,snapshot_id:hash(&raw),evidence_receipt:hash(format!("{group_pin:?}:{offset}:{id}:{n}").as_bytes()),value});val.insert(id,value);
    }bindings.push(b);values.push(val);
   }
   let result=dispatch.dispatch_pinned(plan,&bindings,None)?;let miss=rc.evaluate(ctx,&values)?;
   need(!miss.reused&&miss.receipt.verification==Verification::DualEvaluation&&miss.receipt.results==result.execution.results,"dual evaluation")?;
   let hit=rc.evaluate(ctx,&values)?;need(hit.reused&&hit.receipt.results==result.execution.results,"cache parity")?;
   for (i,r) in result.execution.results.iter().enumerate(){for j in 0..width{
    let failed=candidates[i].2[offset+j]>limits[offset+j];
    need(r[2*width+j]==NodeValue::Boolean(failed),"comparison parity")?;
    if failed{failures[i].insert(offset+j);}
   }comparisons+=width as u64;}
  }
  let mut checks=vec![];let mut eligible=vec![];
  for (i,(layout,mode,worst,per_world,_)) in candidates.into_iter().enumerate(){
   let union: BTreeSet<_>=per_world.values().flat_map(|v|v.iter().copied()).collect();
   need(union==failures[i],"world union parity")?;
   let rank=(worst[0],worst[1],worst[2],worst[3],worst[4],layout,mode);
   if failures[i].is_empty(){eligible.push(rank);}
   checks.push(json!({"layout":layout,"mode":mode,"failed":failures[i],"world_failures":per_world,"worst":worst}));
  }
  eligible.sort();let selected=eligible.first().map(|r|format!("{}:{}",r.5,r.6)).unwrap_or("hold".into());
  *counts.entry(selected.clone()).or_insert(0)+=1;
  decisions.push(json!({"policy":policy,"limits":limits,"review":selected,"checks":checks,"execution_authorized":false}));
 }}}}}}}
 println!("{}",json!({"schema":"turing.native-cross-world-quality.v1","input_sha256":args[2],"decisions":decisions,"counts":counts,"comparisons":comparisons,"cache_hits":c4.stats()?.hits+c1.stats()?.hits,"source_authenticated":false,"execution_authorized":false,"admission":"HOLD"}));Ok(())
}
