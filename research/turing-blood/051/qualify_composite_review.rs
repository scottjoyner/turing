use magnitude_strata_knowledge::turing_composite_review as c;
use std::path::Path;
fn main()->Result<(),Box<dyn std::error::Error>>{
 let a:Vec<_>=std::env::args().collect();assert_eq!(a.len(),2);let p=Path::new(&a[1]);
 let pins=c::Pins{common_key:"8ebe657c851cce07d34c56bd865456a8e53da709af5f85c4760ec89094828d79".into(),common_anchor:"4956e4bce9d427b06fe44efda585f67d09321441c63a7187cc7965370736e00b".into(),common_storage:"a3bc8d1f455ba02b9f76064112a2611fc863581f790d228d0507284ec48513a7".into(),scenario_key:"fb45d678a0d084bdeeb3a1558ef97f9685a9adc1b792c96420839bd4358da979".into(),scenario_anchor:"5031f91bb571e608314e134ec3216532ad5dc834311ee0fdb08a07efad8f1936".into(),custody_a:"b5cf79e318dc3068605cafea121080032ceedf53286d709fcc8907e76b359adb".into(),custody_b:"5ec4d5cf4e38a0a4f4273f1f5c9b4fd2ac2eb9af3f4ad4c8f174a26be5d77675".into(),now:1798826000};
 let r=c::verify(p,&pins)?;assert_eq!(c::verify(p,&pins)?,r);let id=r.identity()?;let mut controls=vec![];
 for (label,i) in [("common key",0),("common anchor",1),("common storage",2),("scenario key",3),("scenario anchor",4),("custody a",5),("custody b",6),("stale time",7),("future time",8),("swapped custody",9)]{
  let mut b=pins.clone();let z="0".repeat(64);match i{0=>b.common_key=z,1=>b.common_anchor=z,2=>b.common_storage=z,3=>b.scenario_key=z,4=>b.scenario_anchor=z,5=>b.custody_a=z,6=>b.custody_b=z,7=>b.now+=301,8=>b.now-=100, _=>std::mem::swap(&mut b.custody_a,&mut b.custody_b)}
  assert!(c::verify(p,&b).is_err(),"{label}");controls.push(label);
 }
 println!("{}",serde_json::json!({"status":"PASS","receipt_raw":serde_json::to_string(&r)?,"identity":id,"controls":controls,"replays":2}));Ok(())
}
