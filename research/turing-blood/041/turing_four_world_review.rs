// Historical Node evidence review. No source authentication or execution authority.
use magnitude_strata_knowledge::{Dispatcher,Instruction,NodeValue,Plan,SourcePin,PinnedBinding,SourceValue};
use serde_json::{Value,json};
use sha2::{Sha256,Digest};
use std::{fs::File,io::Read,path::Path,collections::BTreeMap};
type R<T>=Result<T,Box<dyn std::error::Error>>;
fn need(b:bool,m:&str)->R<()>{if b{Ok(())}else{Err(m.into())}}
fn hash(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn text<'a>(v:&'a Value,k:&str)->R<&'a str>{v[k].as_str().ok_or_else(||format!("missing string {k}").into())}
fn n(v:&Value,k:&str)->R<u64>{v[k].as_u64().ok_or_else(||format!("missing number {k}").into())}
fn pinned(p:&Path,h:&str,max:u64,size:Option<u64>)->R<Value>{
 let mut b=vec![];File::open(p)?.take(max+1).read_to_end(&mut b)?;
 need(pin(h)&&b.len() as u64<=max&&size.is_none_or(|n|n==b.len() as u64)&&format!("{:x}",Sha256::digest(&b))==h,"input pin")?;
 Ok(serde_json::from_slice(&b)?)
}
#[derive(Clone,Debug)]
struct Arm{cap:u64,mode:&'static str,a:[u64;6]}
fn actual(r:&Value)->R<[u64;6]>{Ok([10000-n(r,"aggregate")?,10000-n(r,"floor")?,n(r,"bytes")?,n(r,"decodes")?,n(r,"peakPartial")?,n(r,"rssBytes")?])}
fn plan(w:u16)->Plan{
 let mut instructions=(1..=2*w).map(|id|Instruction::Source{id:id as u32}).collect::<Vec<_>>();
 for i in 0..w{instructions.push(Instruction::Greater{left:i,right:i+w});}
 Plan{instructions,outputs:(2*w..3*w).collect()}
}
fn main()->R<()>{
 let args:Vec<_>=std::env::args().collect();need(args.len()==4,"INPUT_ROOT INVENTORY_SHA256 REFERENCE_SHA256")?;
 let root=Path::new(&args[1]);let inventory=pinned(&root.join("inventory.json"),&args[2],32768,None)?;
 let mut rows:BTreeMap<(u64,u64,u64,String),Value>=BTreeMap::new();
 let inv=inventory.as_array().ok_or("inventory")?;need(inv.len()==64,"inventory size")?;
 for e in inv{
  let(s,w,c,m)=(n(e,"session")?,n(e,"scene")?,n(e,"cap")?,text(e,"mode")?);
  need([1,2].contains(&s)&&[0,1,2,3].contains(&w)&&[1,2,4,8].contains(&c)&&matches!(m,"baseline"|"retained"),"inventory identity")?;
  let name=format!("s{s}-w{w}-r{c}-{m}.json");need(text(e,"file")?==name,"file identity")?;
  let r=pinned(&root.join("arms").join(name),text(e,"sha256")?,65536,Some(n(e,"bytes")?))?;
  need(r["schema"]=="turing.measured-node-arm.v1"&&r["scope"]==(if w<2{"synthetic-oriented-raw-in-memory"}else{"synthetic-front-raw-in-memory"})&&r["scene"]==w&&r["cap"]==c&&r["mode"]==m&&r["sourceAuthenticated"]==false&&r["executionAuthorized"]==false,"arm scope")?;
  need(pin(text(&r,"catalog")?)&&pin(text(&r,"source")?),"world pin")?;
  let q=r["samples"].as_array().ok_or("samples")?;need(q.len()==(if w<2{19}else{18})&&n(&r,"frames")?==(if w<2{19}else{18}),"frames")?;
  let(mut v,mut correct,mut floor,mut reads,mut bytes,mut decoded,mut hits,mut partial,mut staging,mut cache)=(0u64,0u64,10000u64,0u64,0u64,0u64,0u64,0u64,0u64,0u64);
  for x in q{
   let (a,b)=(n(x,"visible")?,n(x,"correct")?);need(a>0&&a<=16384&&b<=a&&n(x,"bps")?==10000*b/a,"frame quality")?;
   v+=a;correct+=b;floor=floor.min(10000*b/a);
   let (st,up,ca)=(n(x,"staging")?,n(x,"stagingUpperBound")?,n(x,"cache")?);
   need(st<=up&&up<=6000000&&n(x,"frameBytes")?==262144&&n(x,"partial")?==st+262144&&ca<=if m=="retained"{150000}else{0},"partial accounting")?;
   let (rd,by,de,hi)=(n(x,"reads")?,n(x,"transport")?,n(x,"newDecodedBytes")?,n(x,"cacheHits")?);
   need(rd<=8&&hi<=8&&by<=1500000&&de<=1500000,"frame resource bounds")?;
   reads+=rd;bytes+=by;decoded+=de;hits+=hi;partial=partial.max(st+262144);staging=staging.max(up);cache=cache.max(ca);
   for k in ["pixels","depth","faces"]{need(pin(text(x,k)?),"frame hash")?;}
  }
  need(n(&r,"visible")?==v&&n(&r,"correct")?==correct&&n(&r,"aggregate")?==10000*correct/v&&n(&r,"floor")?==floor,"quality totals")?;
  need(n(&r,"reads")?==reads&&n(&r,"decodes")?==reads&&n(&r,"bytes")?==bytes&&n(&r,"newDecodedBytes")?==decoded&&n(&r,"hits")?==hits,"resource totals")?;
  need(n(&r,"peakPartial")?==partial&&n(&r,"peakStaging")?==staging&&n(&r,"peakCache")?==cache&&n(&r,"rssBytes")?>0&&n(&r,"rssBytes")?<=1000000000,"resource maxima")?;
  need(rows.insert((s,w,c,m.into()),r).is_none(),"duplicate arm")?;
 }
 let get=|s,w,c,m:&str|rows.get(&(s,w,c,m.into())).ok_or("missing arm");
 for w in [0,1,2,3]{for c in [1,2,4,8]{for m in ["baseline","retained"]{
  let(a,b)=(get(1,w,c,m)?,get(2,w,c,m)?);
  for k in ["catalog","source","frames","aggregate","floor","visible","correct","reads","bytes","decodes","newDecodedBytes","peakPartial","peakStaging","peakCache","hits","samples"]{need(a[k]==b[k],"session parity")?;}
 }for s in [1,2]{
  let(a,b)=(get(s,w,c,"baseline")?,get(s,w,c,"retained")?);
  need(a["catalog"]==b["catalog"]&&a["source"]==b["source"]&&n(a,"reads")?==n(b,"reads")?+n(b,"hits")?&&n(b,"bytes")?<=n(a,"bytes")?,"mode counters")?;
  for (x,y) in a["samples"].as_array().unwrap().iter().zip(b["samples"].as_array().unwrap()){
   for k in ["camera","ids","visible","correct","bps","pixels","depth","faces","visits","clipped"]{need(x[k]==y[k],"mode frame parity")?;}
  }
 }}}
 let mut arms=vec![];
 for c in [1,2,4,8]{for m in ["baseline","retained"]{
  let mut a=[0;6];for s in [1,2]{for w in [0,1,2,3]{let r=actual(get(s,w,c,m)?)?;for i in 0..6{a[i]=a[i].max(r[i]);}}}
  arms.push(Arm{cap:c,mode:m,a});
 }}
 let reference=pinned(&root.join("measured-review.json"),&args[3],524288,None)?;
 need(reference["inventory_sha256"]==args[2]&&reference["execution_authorized"]==false,"reference context")?;
 let p4=plan(4);let p2=plan(2);let dispatch=Dispatcher::new(2)?;
 let snap=hash(args[2].as_bytes());let mut decisions=vec![];let mut comparisons=0;let mut direct=0;let mut holds=0;let mut floor_holds=0;let(mut fold_hold,mut fold_selected,mut fold_pass,mut fold_fail)=(0,0,0,0);
 for q in [3000,6000,9000]{for f in [0,3000,6000,9000]{for b in [4000,8000,14000]{for d in [2,4,8]{for p in [270000,290000,320000]{for rss in [64*1048576,80*1048576]{
  let lim=[10000-q,10000-f,b,d,p,rss];let mut fail=[[false;6];8];
  for (off,width,plan) in [(0usize,4usize,&p4),(4,2,&p2)]{
   let mut bindings=vec![];
   for arm in &arms{
    let mut bind=PinnedBinding::new();
    for (i,v) in arm.a[off..off+width].iter().chain(lim[off..off+width].iter()).enumerate(){
     let id=(i+1)as u32;bind.insert(id,SourcePin{query_identity:hash(format!("measured/{}/{}/{off}/{id}",arm.cap,arm.mode).as_bytes()),version:1,snapshot_id:snap,evidence_receipt:hash(format!("historical/{}/{}/{off}/{id}/{v}/{lim:?}",arm.cap,arm.mode).as_bytes()),value:SourceValue::Integer(*v as i64)});
    }bindings.push(bind);
   }
   let result=dispatch.dispatch_pinned(plan,&bindings,None)?;
   need(result.execution.results.len()==8,"native result count")?;
   for (i,row) in result.execution.results.iter().enumerate(){for j in 0..width{let v=arms[i].a[off+j]>lim[off+j];need(row[2*width+j]==NodeValue::Boolean(v),"native Boolean parity")?;fail[i][off+j]=v;comparisons+=1;}}
  }
  let mut eligible=vec![];let mut relaxed=false;
  for(i,a)in arms.iter().enumerate(){
   let pass=!fail[i].iter().any(|x|*x);
   let mut all=true;for s in [1,2]{for w in [0,1,2,3]{let r=actual(get(s,w,a.cap,a.mode)?)?;all&=(0..6).all(|k|r[k]<=lim[k]);direct+=1;}}
   need(pass==all,"direct arm parity")?;
   if pass{eligible.push(a);}
   relaxed|=fail[i].iter().enumerate().all(|(j,x)|j==1||!*x);
  }
  eligible.sort_by_key(|x|(x.a[2],x.a[3],x.a[4],x.a[5],x.a[1],x.a[0],x.cap,x.mode));
  let review=eligible.first().map(|x|json!([x.cap,x.mode])).unwrap_or(Value::Null);
  let old=&reference["decisions"][decisions.len()];need(old["limits"]==json!([q,f,b,d,p,rss])&&old["review"]==review,"reference parity")?;
  if review.is_null(){holds+=1;if relaxed{floor_holds+=1;}}
  let mut folds=vec![];
  // Independently evaluate held-out world checks from original reports.
  for omit in [0,1,2,3]{
   let mut training=vec![];
   for a in &arms{
    let mut v=[0;6];
    for s in [1,2]{for w in [0,1,2,3]{if w!=omit{let r=actual(get(s,w,a.cap,a.mode)?)?;for i in 0..6{v[i]=v[i].max(r[i]);}}}}
    if (0..6).all(|i|v[i]<=lim[i]){training.push(Arm{cap:a.cap,mode:a.mode,a:v});}
   }
   training.sort_by_key(|x|(x.a[2],x.a[3],x.a[4],x.a[5],x.a[1],x.a[0],x.cap,x.mode));
   let fold=if let Some(a)=training.first(){
    let mut ok=true;for s in [1,2]{let r=actual(get(s,omit,a.cap,a.mode)?)?;ok&=(0..6).all(|i|r[i]<=lim[i]);}
    fold_selected+=1;if ok{fold_pass+=1;}else{fold_fail+=1;}
    json!({"world":omit,"review":[a.cap,a.mode],"passes":ok})
   }else{fold_hold+=1;json!({"world":omit,"review":null,"passes":null})};
   folds.push(fold);
  }
  need(old["folds"]==json!(folds),"withheld world parity")?;
  decisions.push(json!({"limits":[q,f,b,d,p,rss],"review":review,"folds":folds,"execution_authorized":false}));
 }}}}}}
 need(decisions.len()==648&&reference["scenarios"]==648&&reference["additional_floor_holds"]==floor_holds,"summary")?;
 println!("{}",json!({"schema":"turing.native-measured-review.v1","inventory_sha256":args[2],"decisions":decisions,"comparisons":comparisons,"direct_arm_checks":direct,"holds":holds,"additional_floor_holds":floor_holds,"leave_one_world_out":{"hold":fold_hold,"selected":fold_selected,"passed":fold_pass,"failed":fold_fail},"source_authenticated":false,"execution_authorized":false,"admission":"HOLD"}));Ok(())
}
