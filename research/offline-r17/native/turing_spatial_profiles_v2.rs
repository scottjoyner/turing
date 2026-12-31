// Research-only profile-aware planning from pinned synthetic timing evidence and a native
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
struct Evidence{catalog:[u8;32],source:[u8;32],report:[u8;32],anchor:[u8;32],revision:u64,profile:[u8;32]}
fn profile(root:&Path,nas:&Path,row:&Value,matrix_pin:[u8;32],anchor_pin:&str,host:&str,scene:&str,triangles:u64,arm:&str,catalog:&str,source:&str,bytes:u64)->Result<(Evidence,Costs,Costs),E>{
 let count=4u64;
 need(["small","large"].contains(&scene)&&["localWarm","nasWarm","localEvictionAdvised"].contains(&arm),"unsupported profile")?;
 need(row["schema"]=="turing.spatial-storage-profile.v2"&&row["host"]["name"]==host&&row["host"]["arch"]=="x64"&&row["host"]["cpu"].as_str().is_some_and(|s|!s.is_empty()&&s.len()<=128)&&row["host"]["node"].as_str().is_some_and(|s|!s.is_empty()&&s.len()<=32)&&row["scene"]==scene&&row["triangles"].as_u64()==Some(triangles)&&row["oracleFaces"].as_u64().and_then(|f|f.checked_mul(2))==Some(triangles)&&row["frames"].as_u64().is_some_and(|f|f>0&&f<=16)&&row["tiles"].as_u64().is_some_and(|t|t>0&&t<=128)&&row["status"]=="PASS"&&row["scope"]=="synthetic-single-host-local-journal-storage-matrix"&&row["regions"].as_u64()==Some(count)&&row["catalog"]==catalog&&row["source"]==source&&row["canonicalBytes"].as_u64()==Some(bytes)&&row["productionAdmission"]==false&&row["journalUnchanged"]==true,"profile identity or scope mismatch")?;
 let dir=root.join(scene);
 let ap=pin(anchor_pin)?;let raw=bounded(&dir.join("anchor1.json"),4096)?;need(digest(&raw)==ap,"anchor digest")?;
 let anchor:JournalRevisionAnchor=serde_json::from_slice(&raw)?;
 let manifest=turing_spatial::retrieve(&dir.join("spatial.sgj"),&anchor,catalog,source)?;
 let m:Value=serde_json::from_slice(&manifest)?;let regions=m["partitions"].as_array().ok_or("regions")?;
 need(regions.len() as u64==count,"region count")?;
 let asset_dir=if arm=="nasWarm"{nas.join(format!("nas-{scene}"))}else{dir};
 let mut total=0u64;
 for e in regions{
  let id=e["id"].as_str().ok_or("region id")?;
  let n=e["bytes"].as_u64().ok_or("region bytes")?;need(n>0&&n<=1500000,"region bound")?;
  let data=bounded(&asset_dir.join(format!("{id}.bin")),n as usize)?;
  need(data.len()==n as usize&&hx(&digest(&data))==e["pin"]["digest"].as_str().ok_or("asset pin")?,"asset digest or length")?;
  total+=n;
 }
 need(total==bytes,"asset byte count")?;
 let pairs=row["pairs"].as_array().ok_or("timing rows")?;need(pairs.len()==12,"sample count")?;
 let mut a=Vec::new();let mut b=Vec::new();
 // retain floating input until median calculation, then round to integer us
 for pair in pairs {let x=pair["regenerate"].as_f64().ok_or("regen sample")?;let y=pair[arm].as_f64().ok_or("reuse sample")?;us(&pair["regenerate"])?;us(&pair[arm])?;a.push(x);b.push(y);}
 a.sort_by(f64::total_cmp);b.sort_by(f64::total_cmp);
 let median=|v:&[f64]|((v[5]+v[6])*500.).round() as i64;
 let local=us(&row["localSetupMs"])?;let nas_extra=us(&row["nasCopyVerifyMs"])?;
 let combined=us(&row["combinedSetupMs"])?;
 need((local+nas_extra-combined).abs()<=1,"setup accounting")?;
 let setup=if arm=="nasWarm"{combined}else{local};
 let nominal=Costs{regen:median(&a),reuse:median(&b),setup};
 let envelope=Costs{regen:(a[0]*1000.).floor() as i64,reuse:(b[11]*1000.).ceil() as i64,setup};
 need(nominal.regen==us(&row["summary"]["regenerate"]["medianMs"])?&&nominal.reuse==us(&row["summary"][arm]["medianMs"])?,"median mismatch")?;
 let mut h=Sha256::new();h.update(b"turing/magnitude-storage-profile/v2\0");h.update(matrix_pin);h.update(ap);h.update(pin(catalog)?);h.update(pin(source)?);h.update(count.to_le_bytes());h.update(bytes.to_le_bytes());h.update(triangles.to_le_bytes());for v in [host,scene,row["host"]["arch"].as_str().unwrap(),row["host"]["cpu"].as_str().unwrap(),row["host"]["node"].as_str().unwrap()]{h.update((v.len() as u32).to_le_bytes());h.update(v.as_bytes());}h.update((arm.len() as u32).to_le_bytes());h.update(arm.as_bytes());
 let evidence=Evidence{catalog:pin(catalog)?,source:pin(source)?,report:matrix_pin,anchor:ap,revision:anchor.revision,profile:h.finalize().into()};
 Ok((evidence,nominal,envelope))
}
fn evaluate(d:&Dispatcher,e:&Evidence,c:Costs,n:u32)->Result<(i64,bool,String),E>{
 need((1..=64).contains(&n)&&c.regen>0&&c.reuse>0&&c.setup>=0,"cost/request bound")?;
 let a=c.regen.checked_mul(n as i64).ok_or("cost overflow")?;let b=c.reuse.checked_mul(n as i64).ok_or("cost overflow")?;
 let plan=Plan{instructions:vec![Instruction::Source{id:1},Instruction::Source{id:2},Instruction::Source{id:3},Instruction::Sum{dependencies:vec![1,2]},Instruction::Difference{left:0,right:3},Instruction::Greater{left:0,right:3}],outputs:vec![3,4,5]};
 let mut h=Sha256::new();h.update(b"turing/magnitude-spatial-economics/v1\0");h.update(e.source);h.update(e.report);h.update(e.anchor);h.update(e.catalog);h.update(e.profile);h.update(n.to_le_bytes());for v in [c.regen,c.reuse,c.setup]{h.update(v.to_le_bytes());}let receipt:[u8;32]=h.finalize().into();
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
 let args:Vec<_>=std::env::args().collect();need(args.len()==7,"usage: LOCAL_ROOT NAS_ROOT MATRIX_SHA EXPECTED_HOST SMALL_ANCHOR_SHA LARGE_ANCHOR_SHA")?;
 let root=Path::new(&args[1]);let nas=Path::new(&args[2]);
 let raw=bounded(&root.join("matrix-v2.json"),65536)?;let matrix_pin=pin(&args[3])?;need(digest(&raw)==matrix_pin,"matrix digest")?;
 let matrix:Vec<Value>=serde_json::from_slice(&raw)?;need(matrix.len()==2,"profile inventory")?;
 let d=Dispatcher::new(8)?;let mut output=Vec::new();let mut seen=std::collections::BTreeSet::new();
 let host=&args[4];
 need(!host.is_empty()&&host.len()<=64,"host expectation")?;
 for (i,scene) in ["small","large"].iter().copied().enumerate(){
  let row=&matrix[i];let triangles=row["triangles"].as_u64().ok_or("triangles")?;let catalog=row["catalog"].as_str().ok_or("catalog")?;let source=row["source"].as_str().ok_or("source")?;let bytes=row["canonicalBytes"].as_u64().ok_or("bytes")?;
  for arm in ["localWarm","nasWarm","localEvictionAdvised"]{
   let (e,nominal,envelope)=profile(root,nas,row,matrix_pin,&args[5+i],host,scene,triangles,arm,catalog,source,bytes)?;
   need(seen.insert(e.profile),"profile identity collision")?;
   let mut first_nominal=None;let mut first_envelope=None;let mut cases=Vec::new();
   for n in 1..=64{let (a,pa,ap)=evaluate(&d,&e,nominal,n)?;let (b,pb,bp)=evaluate(&d,&e,envelope,n)?;need(b<=a,"range ordering")?;if pa&&first_nominal.is_none(){first_nominal=Some(n)}if pb&&first_envelope.is_none(){first_envelope=Some(n)}cases.push(json!({"requests":n,"median_saving_us":a,"observed_range_saving_us":b,"median_prefers_reuse":pa,"range_prefers_reuse":pb,"median_provenance":ap,"range_provenance":bp}));}
   output.push(json!({"regions":4,"host":host,"scene":scene,"triangles":triangles,"storage":arm,"asset_bytes":bytes,"catalog":catalog,"source":source,"profile":hx(&e.profile),"median_us":[nominal.regen,nominal.reuse,nominal.setup],"observed_range_us":[envelope.regen,envelope.reuse,envelope.setup],"first_median_profitable":first_nominal,"first_range_profitable":first_envelope,"cases":cases}));
  }
 }
 let row=&matrix[0];let catalog=row["catalog"].as_str().unwrap();let source=row["source"].as_str().unwrap();let bytes=row["canonicalBytes"].as_u64().unwrap();let tri=row["triangles"].as_u64().unwrap();
 need(profile(root,nas,row,matrix_pin,&args[5],"wrong-host","small",tri,"localWarm",catalog,source,bytes).is_err(),"cross-host substitution")?;
 need(profile(root,nas,row,matrix_pin,&args[5],host,"large",tri,"localWarm",catalog,source,bytes).is_err(),"cross-scene substitution")?;
 need(profile(root,nas,row,matrix_pin,&args[5],host,"small",tri+2,"localWarm",catalog,source,bytes).is_err(),"wrong triangles")?;
 need(profile(root,nas,row,matrix_pin,&args[5],host,"small",tri,"coldVerified",catalog,source,bytes).is_err(),"unsupported cache class")?;
 need(profile(root,nas,row,matrix_pin,&args[6],host,"small",tri,"localWarm",catalog,source,bytes).is_err(),"cross-anchor substitution")?;
 need(profile(root,nas,row,matrix_pin,&args[5],host,"small",tri,"localWarm",catalog,source,bytes+1).is_err(),"wrong bytes")?;
 need(profile(root,nas,row,matrix_pin,&args[5],host,"small",tri,"localWarm",matrix[1]["catalog"].as_str().unwrap(),source,bytes).is_err(),"cross-catalog substitution")?;
 need(profile(root,nas,row,matrix_pin,&args[5],host,"small",tri,"localWarm",catalog,matrix[1]["source"].as_str().unwrap(),bytes).is_err(),"cross-source substitution")?;
 println!("{}",json!({"status":"PASS","matrix_sha256":args[3],"scope":"historical-synthetic-profile-advice-only","native_evaluations":768,"native_replays":768,"independent_result_node_comparisons":2304,"negative_controls":8,"profiles":output,"production_execution_authorized":false,"admission":"HOLD","range_note":"observed min regeneration versus max reuse, single measured storage-specific setup; not a statistical or future bound"}));
 Ok(())
}
