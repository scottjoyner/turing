// Research-only planning from pinned synthetic timing evidence and a native
// historical spatial catalog. No dispatch of asset generation or host jobs.
use magnitude_strata_knowledge::{Dispatcher,Instruction,Plan,SourceValue,NodeValue,SourcePin,PinnedBinding,Verification};
use sensorgraft::{journal::JournalRevisionAnchor,turing_spatial};
use serde_json::{Value,json};
use sha2::{Sha256,Digest};
use std::{collections::BTreeMap,path::Path,io::Read};
type E=Box<dyn std::error::Error>;
fn need(ok:bool,msg:&str)->Result<(),E>{if ok{Ok(())}else{Err(msg.into())}}
fn bounded(p:&Path,max:usize)->Result<Vec<u8>,E>{let f=std::fs::File::open(p)?;need(f.metadata()?.is_file(),"regular file required")?;let mut b=Vec::new();f.take(max as u64+1).read_to_end(&mut b)?;need(!b.is_empty()&&b.len()<=max,"byte bound")?;Ok(b)}
fn digest(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn hx(b:&[u8])->String{b.iter().map(|x|format!("{x:02x}")).collect()}
fn pin(s:&str)->Result<[u8;32],E>{need(s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)),"external digest syntax")?;let mut b=[0;32];for i in 0..32{b[i]=u8::from_str_radix(&s[2*i..2*i+2],16)?;}need(b!=[0;32],"zero digest")?;Ok(b)}
fn us(v:&Value)->Result<i64,E>{let f=v.as_f64().ok_or("timing number")?;need(f.is_finite()&&f>0.0&&f<=100000.0,"timing bound")?;let n=(f*1000.0).round() as i64;need(n>0,"timing resolution")?;Ok(n)}
#[derive(Clone,Copy)]
struct Costs{regen:i64,reuse:i64,setup:i64}
struct Evidence{cost:Costs,catalog:[u8;32],source:[u8;32],report:[u8;32],anchor:[u8;32],revision:u64}
fn verify(root:&Path,report_pin:&str,anchor_pin:&str,catalog:&str,source:&str)->Result<Evidence,E>{
 let report=bounded(&root.join("report.json"),65536)?;let rp=pin(report_pin)?;need(digest(&report)==rp,"report digest")?;
 let r:Value=serde_json::from_slice(&report)?;
 need(r["status"]=="PASS"&&r["scope"]=="synthetic-local-warm-filesystem"&&r["catalog"]==catalog&&r["source"]==source&&r["productionAdmission"]==false&&r["journalUnchanged"]==true,"report contract")?;
 let pairs=r["pairs"].as_array().ok_or("timing pairs")?;need(pairs.len()==11,"pair count")?;
 let mut a=Vec::new();let mut b=Vec::new();for p in pairs{a.push(us(&p["regenerateMs"])?);b.push(us(&p["reuseMs"])?);}a.sort();b.sort();
 let cost=Costs{regen:a[5],reuse:b[5],setup:us(&r["publicationAndAssetWriteMs"])?};
 need(cost.regen==us(&r["regenerationMedianMs"])?&&cost.reuse==us(&r["reuseMedianMs"])?,"median mismatch")?;
 let anchor=bounded(&root.join("anchor1.json"),4096)?;let ap=pin(anchor_pin)?;need(digest(&anchor)==ap,"anchor digest")?;
 let anchor:JournalRevisionAnchor=serde_json::from_slice(&anchor)?;
 let raw=turing_spatial::retrieve(&root.join("spatial.sgj"),&anchor,catalog,source)?;
 let m:Value=serde_json::from_slice(&raw)?;
 let regions=m["partitions"].as_array().ok_or("regions")?;
 need(r["regions"].as_u64()==Some(regions.len() as u64),"region count")?;
 let mut total=0u64;
 for e in regions{
  let id=e["id"].as_str().ok_or("region id")?;
  let n=e["bytes"].as_u64().ok_or("region bytes")?;need(n>0&&n<=1500000,"region bound")?;
  let bytes=bounded(&root.join(format!("{id}.bin")),n as usize)?;
  need(bytes.len()==n as usize&&hx(&digest(&bytes))==e["pin"]["digest"].as_str().ok_or("asset pin")?,"asset digest or length")?;
  total+=n;
 }
 need(r["canonicalBytes"].as_u64()==Some(total),"asset byte count")?;
 Ok(Evidence{cost,catalog:pin(catalog)?,source:pin(source)?,report:rp,anchor:ap,revision:anchor.revision})
}
fn evaluate(d:&Dispatcher,e:&Evidence,c:Costs,n:u32)->Result<(i64,bool,String),E>{
 need((1..=64).contains(&n)&&c.regen>0&&c.reuse>0&&c.setup>=0,"cost/request bound")?;
 let a=c.regen.checked_mul(n as i64).ok_or("cost overflow")?;let b=c.reuse.checked_mul(n as i64).ok_or("cost overflow")?;
 let plan=Plan{instructions:vec![Instruction::Source{id:1},Instruction::Source{id:2},Instruction::Source{id:3},Instruction::Sum{dependencies:vec![1,2]},Instruction::Difference{left:0,right:3},Instruction::Greater{left:0,right:3}],outputs:vec![3,4,5]};
 let mut h=Sha256::new();h.update(b"turing/magnitude-spatial-economics/v1\0");h.update(e.source);h.update(e.report);h.update(e.anchor);h.update(e.catalog);h.update(n.to_le_bytes());for v in [c.regen,c.reuse,c.setup]{h.update(v.to_le_bytes());}let receipt:[u8;32]=h.finalize().into();
 let mut row:PinnedBinding=BTreeMap::new();
 for (id,v) in [(1u32,a),(2,b),(3,c.setup)]{let mut q=Sha256::new();q.update(b"turing/magnitude-cost-input/v1\0");q.update(id.to_le_bytes());q.update(n.to_le_bytes());row.insert(id,SourcePin{query_identity:q.finalize().into(),version:e.revision,snapshot_id:e.catalog,evidence_receipt:receipt,value:SourceValue::Integer(v)});}
 let inputs=[row];let result=d.dispatch_pinned(&plan,&inputs,None)?;
 need(result.execution.verification==Verification::DualEvaluation,"native dual evaluation required")?;
 let expected=a.checked_sub(b.checked_add(c.setup).ok_or("cost overflow")?).ok_or("cost overflow")?;
 let values=&result.execution.results[0];
 need(values[3]==NodeValue::Integer(b+c.setup)&&values[4]==NodeValue::Integer(expected)&&values[5]==NodeValue::Boolean(expected>0),"independent arithmetic parity")?;
 d.replay_pinned(&plan,&inputs,None,&result)?;
 Ok((expected,expected>0,hx(&result.provenance_sha256)))
}
fn main()->Result<(),E>{
 let args:Vec<_>=std::env::args().collect();need(args.len()==6,"usage: ROOT REPORT_SHA ANCHOR_SHA CATALOG_SHA SOURCE_SHA")?;
 let root=Path::new(&args[1]);let e=verify(root,&args[2],&args[3],&args[4],&args[5])?;
 let d=Dispatcher::new(8)?;let mut rows=Vec::new();let mut first=None;
 for n in 1..=64{let (saving,prefer,provenance)=evaluate(&d,&e,e.cost,n)?;if prefer&&first.is_none(){first=Some(n);}rows.push(json!({"requests":n,"saving_us":saving,"prefer_reuse":prefer,"provenance":provenance}));}
 // Independently specified arithmetic cases, not new measured timing profiles.
 for (c,n,expected) in [(Costs{regen:100,reuse:100,setup:0},1,0),(Costs{regen:99,reuse:100,setup:0},5,-5),(Costs{regen:110,reuse:100,setup:20},2,0),(Costs{regen:110,reuse:100,setup:20},3,10)]{let (v,p,_)=evaluate(&d,&e,c,n)?;need(v==expected&&p==(expected>0),"counterfactual arithmetic")?;}
 need(verify(root,&"f".repeat(64),&args[3],&args[4],&args[5]).is_err(),"wrong report pin accepted")?;
 need(verify(root,&args[2],&"f".repeat(64),&args[4],&args[5]).is_err(),"wrong anchor pin accepted")?;
 need(verify(root,&args[2],&args[3],&args[4],&"f".repeat(64)).is_err(),"wrong source pin accepted")?;
 need(evaluate(&d,&e,e.cost,0).is_err()&&evaluate(&d,&e,e.cost,65).is_err(),"request bounds")?;
 println!("{}",json!({"status":"PASS","scope":"historical-synthetic-advisory-only","regen_us":e.cost.regen,"reuse_us":e.cost.reuse,"setup_us":e.cost.setup,"first_profitable_repeat_count":first,"native_evaluations":68,"native_replays":68,"counterfactual_cases":4,"negative_controls":5,"rows":rows,"production_execution_authorized":false,"admission":"HOLD"}));
 Ok(())
}
