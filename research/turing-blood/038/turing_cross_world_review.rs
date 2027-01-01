// Historical synthetic review only. No fleet execution authority.
use magnitude_strata_knowledge::{Dispatcher,Instruction,NodeValue,Plan,SourcePin,PinnedBinding,SourceValue};
use serde_json::{Value,json};
use sha2::{Sha256,Digest};
use std::{fs::File,io::Read,path::Path,collections::BTreeMap};
type R<T>=Result<T,Box<dyn std::error::Error>>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn hash(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn pinned(p:&Path,h:&str)->R<Value>{let mut b=vec![];File::open(p)?.take(262145).read_to_end(&mut b)?;need(b.len()<=262144&&format!("{:x}",Sha256::digest(&b))==h,"input pin")?;Ok(serde_json::from_slice(&b)?)}
fn n(v:&Value,k:&str)->R<u64>{v[k].as_u64().ok_or_else(||format!("missing number {k}").into())}
#[derive(Clone,Debug)]
struct Arm{cap:u64,mode:&'static str,aggregate:u64,floor:u64,reads:u64,bytes:u64,sum_bytes:u64}
fn main()->R<()>{
 let a:Vec<_>=std::env::args().collect();need(a.len()==2,"INPUT_ROOT")?;let root=Path::new(&a[1]);
 let mut worlds:BTreeMap<String,BTreeMap<u64,Value>>=BTreeMap::new();
 let pins=[("front.json","192131b500a28cc230c721f6ed0d38516acd142698212942ccada617947c7342"),("oriented.json","3d0a55cce05d2829c1bbf4035cf940719c2b1c4be43d02a20a7ff40eac13eba4")];
 for (name,pin) in pins{
  let r=pinned(&root.join(name),pin)?;need(r["status"]=="PASS"&&r["productionAdmission"]==false,"scope")?;
  for row in r["rows"].as_array().ok_or("rows")?{
   let cap=n(row,"cap")?;need([1,2,4,8].contains(&cap),"cap")?;
   let q=row["quality"].as_array().ok_or("quality")?;need(q.len()==if name=="front.json"{18}else{19},"frames")?;
   let(mut visible,mut correct,mut floor)=(0,0,10000);
   for f in q{let(v,c)=(n(f,"visible")?,n(f,"correct")?);need(v>0&&v<=16384&&c<=v&&n(f,"extra")?==0,"coverage")?;let bps=10000*c/v;need(bps==n(f,"bps")?,"frame arithmetic")?;visible+=v;correct+=c;floor=floor.min(bps);}
   need(visible==n(row,"visible")?&&correct==n(row,"correct")?&&10000*correct/visible==n(row,"aggregate")?&&floor==n(row,"floor")?,"row arithmetic")?;
   need(worlds.entry(format!("{name}:{}",row["scene"])).or_default().insert(cap,row.clone()).is_none(),"duplicate")?;
  }
 }
 need(worlds.len()==4&&worlds.values().all(|w|w.len()==4),"inventory")?;
 let mut arms=vec![];
 for cap in [1,2,4,8]{for mode in ["baseline","retained"]{
  let mut arm=Arm{cap,mode,aggregate:10000,floor:10000,reads:0,bytes:0,sum_bytes:0};
  for w in worlds.values(){let r=w.get(&cap).ok_or("cap")?;arm.aggregate=arm.aggregate.min(n(r,"aggregate")?);arm.floor=arm.floor.min(n(r,"floor")?);arm.reads=arm.reads.max(n(&r[mode],"reads")?);let b=n(&r[mode],"bytes")?;arm.bytes=arm.bytes.max(b);arm.sum_bytes+=b;}
  arms.push(arm);
 }}
 let expected=pinned(&root.join("review.json"),"d744d0018c8f4dc8700e909b064661e2f0a73e768ab8efbffe56f4c8912c8a2f")?;
 let mut instructions=(1..=8).map(|id|Instruction::Source{id}).collect::<Vec<_>>();
 for i in 0..4{instructions.push(Instruction::Greater{left:i,right:i+4});}
 let plan=Plan{instructions,outputs:(8..12).collect()};
 let dispatch=Dispatcher::new(2)?;
 let snapshot=hash(b"192131b500a28cc230c721f6ed0d38516acd142698212942ccada617947c7342:3d0a55cce05d2829c1bbf4035cf940719c2b1c4be43d02a20a7ff40eac13eba4");
 let mut decisions=vec![];let mut comparisons=0;let mut holds=0;
 for quality in [3000,5000,7000,9000]{for floor in [0,2500,5000,7000,9000]{for reads in [2,4,6,8]{for bytes in [3000,6000,10000,15000]{
  let limits=[10000-quality,10000-floor,reads,bytes];let mut bindings=vec![];
  for arm in &arms{
   let actual=[10000-arm.aggregate,10000-arm.floor,arm.reads,arm.bytes];
   let mut b=PinnedBinding::new();
   for (i,v) in actual.iter().chain(limits.iter()).enumerate(){let id=(i+1)as u32;b.insert(id,SourcePin{query_identity:hash(format!("cross-world/{}/{}/{id}",arm.cap,arm.mode).as_bytes()),version:1,snapshot_id:snapshot,evidence_receipt:hash(format!("historical/{}/{}/{id}/{v}/{limits:?}",arm.cap,arm.mode).as_bytes()),value:SourceValue::Integer(*v as i64)});}
   bindings.push(b);
  }
  let result=dispatch.dispatch_pinned(&plan,&bindings,None)?;
  let mut eligible=vec![];
  for (arm,row) in arms.iter().zip(&result.execution.results){
   let actual=[10000-arm.aggregate,10000-arm.floor,arm.reads,arm.bytes];
   let mut pass=true;for i in 0..4{let fail=actual[i]>limits[i];need(row[8+i]==NodeValue::Boolean(fail),"native comparison parity")?;pass&=!fail;comparisons+=1;}
   if pass{eligible.push(arm);}
  }
  eligible.sort_by_key(|x|(x.bytes,x.sum_bytes,x.reads,10000-x.floor,10000-x.aggregate,x.cap,x.mode));
  let review=eligible.first().map(|x|json!([x.cap,x.mode])).unwrap_or(Value::Null);
  let old=&expected["decisions"][decisions.len()];need(old["limits"]==json!([quality,floor,reads,bytes])&&old["review"]==review,"Python native decision parity")?;
  if review.is_null(){holds+=1;}
  decisions.push(json!({"limits":[quality,floor,reads,bytes],"review":review,"execution_authorized":false}));
 }}}}
 need(decisions.len()==320&&holds==259,"summary parity")?;
 println!("{}",json!({"schema":"turing.native-cross-world-review.v1","decisions":decisions,"comparisons":comparisons,"holds":holds,"source_authenticated":false,"execution_authorized":false,"admission":"HOLD"}));
 Ok(())
}
