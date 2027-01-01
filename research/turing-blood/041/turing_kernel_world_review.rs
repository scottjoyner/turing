// Historical browser evidence review, not admission. All external evidence pins remain advisory.
use magnitude_strata_knowledge::{Dispatcher,Instruction,NodeValue,Plan,SourcePin,PinnedBinding,SourceValue,Verification,result_cache::ResultCache};
use serde_json::{Value,json};
use sha2::{Sha256,Digest};
use std::{collections::{BTreeMap,BTreeSet},fs::File,io::Read};
type R<T>=Result<T,Box<dyn std::error::Error>>;
fn need(b:bool,s:&str)->R<()>{if b{Ok(())}else{Err(s.into())}}
fn hash(b:&[u8])->[u8;32]{Sha256::digest(b).into()}
fn hex(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn st<'a>(v:&'a Value,k:&str)->R<&'a str>{v[k].as_str().ok_or_else(||format!("string {k}").into())}
fn n(v:&Value,k:&str)->R<u64>{v[k].as_u64().ok_or_else(||format!("integer {k}").into())}
fn arr<'a>(v:&'a Value,k:&str)->R<&'a Vec<Value>>{v[k].as_array().ok_or_else(||format!("array {k}").into())}
fn pin(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn raw(v:&Value,k:&str)->R<Value>{Ok(serde_json::from_str(st(v,k)?)?)}
fn main()->R<()>{
 let a:Vec<_>=std::env::args().collect();need(a.len()==3,"BUNDLE SHA256")?;
 let mut bytes=vec![];File::open(&a[1])?.take(2097153).read_to_end(&mut bytes)?;
 need(bytes.len()<=2097152&&hex(&bytes)==a[2],"bundle pin")?;
 let b:Value=serde_json::from_slice(&bytes)?;
 need(b["schema"]=="turing.kernel-world-review.v1"&&b["source_authenticated"]==false&&b["execution_authorized"]==false,"bundle contract")?;
 for k in ["world_input_sha256","world_requests_sha256","world_result_sha256","browser_qualification_sha256"]{need(pin(st(&b,k)?),"provenance pin")?;}
 let arms=arr(&b,"arms")?;let pairs=arr(&b,"pairs")?;need(arms.len()==8&&pairs.len()==216,"inventory")?;
 let mut task_peaks=BTreeMap::new();let mut units=BTreeSet::new();let mut catalog=BTreeMap::new();let mut groups:BTreeMap<(String,String),Vec<(u64,u64,u64,u64,String,String)>>=BTreeMap::new();let mut seen=BTreeSet::new();let mut batches=BTreeSet::new();
 for arm in arms{
  let q=raw(arm,"request_raw")?;let r=raw(arm,"receipt_raw")?;let s=raw(arm,"samples_raw")?;let x=raw(arm,"report_raw")?;
  for (k,f) in [("request_sha256","request_raw"),("samples_sha256","samples_raw"),("report_sha256","report_raw")]{need(st(&r,k)?==hex(st(arm,f)?.as_bytes()),"raw evidence pin")?;}
  need(q["schema"]=="turing.browser-supervision.request.v1"&&r["schema"]=="turing.browser-supervision.receipt.v1"&&q["cap"]==8&&q["execution_authorized"]==false&&r["execution_authorized"]==false&&r["source_authenticated"]==false&&r["cleanup"]==true&&r["outcome"]=="REVIEW"&&r["reason"]=="completed","supervisor contract")?;
  let l=st(&q,"layout")?;let m=st(&q,"mode")?;let p=n(&q,"pressure_mib")?;
  need(["xy","xz"].contains(&l)&&["baseline","decoded"].contains(&m)&&[0,32].contains(&p)&&seen.insert((l.to_owned(),m.to_owned(),p)),"arm identity")?;
  let c=st(&q,"catalog")?;for k in ["catalog","source","module","oracle","manifest","served_sha256"]{need(pin(st(&q,k)?),"catalog pins")?;}
  if let Some(old)=catalog.insert(l.to_owned(),c.to_owned()){need(old==c,"mixed browser catalog")?;}
  let samples=s.as_array().ok_or("samples array")?;need(!samples.is_empty()&&samples.len()<=2048&&samples.len()as u64==n(&r,"sample_count")?,"sample inventory")?;
  let mut peak=0;let mut elapsed=0;
  for v in samples{let t=n(v,"elapsed_ms")?;need(t>=elapsed,"sample order")?;elapsed=t;peak=peak.max(n(v,"rss_bytes")?);}
  need(peak==n(&r,"peak_sampled_group_rss_bytes")?&&elapsed==n(&r,"elapsed_ms")?&&peak>0&&peak<=n(&q,"rss_limit_bytes")?&&elapsed<=n(&q,"deadline_ms")?,"sample envelope")?;
  need(x["status"]=="PASS"&&x["allocationIntegrity"]==true&&n(&x,"pressureMiB")?==p&&arr(&x,"results")?.len()==1,"report contract")?;
  let y=&x["results"][0];let e=&y["receipt"];
  need(y["layout"]==l&&y["mode"]==m&&y["cap"]==8&&y["runtimeFrames"]==33&&y["shadowMatches"]==33&&y["domFrames"]==if m=="baseline"{33}else{0},"workload scope")?;
  let batch=st(arm,"batch")?;need(pin(batch)&&batches.insert(batch.to_owned())&&e["sha256"]==batch&&pin(st(arm,"journal")?)&&arr(&e["payload"],"records")?.len()==33&&e["payload"]["dropped"]==0,"anchored observation binding")?;
  for z in arr(&e["payload"],"records")?{need(z["manifestId"]==c&&z["moduleDigest"]==q["module"]&&z["comparison"]=="match"&&z["outcome"]=="committed","observation context")?;}
  let k=&arm["kernel"];let pins=&arm["kernel_pins"];
  for name in ["request.json","before.json","after.json","result.json","properties.txt"]{need(st(pins,name)?==hex(st(k,name)?.as_bytes()),"kernel raw pin")?;}
  let kr=raw(k,"request.json")?;let kb=raw(k,"before.json")?;let ka=raw(k,"after.json")?;let kz=raw(k,"result.json")?;
  let unit=st(&kr,"unit")?;let cg=st(&ka,"cgroup")?;
  need(kr["schema"]=="turing.kernel-scope.request.v1"&&kr["kind"]=="browser"&&kr["label"]==arm["label"]&&kr["execution_authorized"]==false&&unit.starts_with("turing-040-")&&unit.ends_with(".service")&&units.insert(unit.to_owned())&&cg.ends_with(&format!("/{unit}"))&&kb["cgroup"]==cg&&kb["phase"]=="before"&&ka["phase"]=="after","kernel context")?;
  need(kr["memory_max"]==1610612736u64&&kr["swap_max"]==0&&kr["tasks_max"]==384&&kr["deadline_sec"]==30,"qualified scope")?;
  for v in [&kb,&ka]{need(v["memory.max"]=="1610612736"&&v["memory.swap.max"]=="0"&&v["memory.swap.peak"]=="0"&&v["pids.max"]=="384"&&v["memory.oom.group"]=="1","kernel readback")?;}
  let props:BTreeMap<_,_>=st(k,"properties.txt")?.lines().filter_map(|x|x.split_once('=')).collect();
  need(props.get("RuntimeMaxUSec")==Some(&"30s")&&props.get("KillMode")==Some(&"control-group")&&props.get("OOMPolicy")==Some(&"kill")&&props.get("MemoryMax")==Some(&"1610612736")&&props.get("MemorySwapMax")==Some(&"0")&&props.get("TasksMax")==Some(&"384"),"manager readback")?;
  let events:BTreeMap<_,_>=st(&ka,"memory.events.local")?.lines().filter_map(|x|x.split_once(' ')).collect();
  need(["max","oom","oom_kill","oom_group_kill"].iter().all(|k|events.get(k)==Some(&"0"))&&ka["pids.events"]=="max 0","kernel events")?;
  need(kz["returncode"]==0&&kz["scope_removed"]==true&&kz["execution_authorized"]==false&&kz["service_result"]=="success"&&ka["service_result"]=="success","scope completion")?;
  let charge=st(&ka,"memory.peak")?.parse::<u64>()?;let tasks=st(&ka,"pids.peak")?.parse::<u64>()?;let service_ms=n(&kz,"elapsed_ms")?;
  need(charge>0&&charge<=1610612736&&tasks>0&&tasks<=384&&service_ms>=elapsed&&service_ms<=35000,"kernel envelope")?;
  let mut membership=0;
  for z in samples{let c=n(z,"membership_checked")?;need(z["cgroup"]==format!("0::{cg}")&&c<=n(z,"processes")?,"membership scope")?;membership+=c;}
  need(membership>0,"membership evidence")?;
  task_peaks.entry((l.to_owned(),m.to_owned())).or_insert_with(Vec::new).push(tasks);
  groups.entry((l.to_owned(),m.to_owned())).or_default().push((charge,service_ms,n(y,"transport")?,n(y,"peakPartial")?,hex(st(arm,"receipt_raw")?.as_bytes()),batch.to_owned()));
 }
 let keys:Vec<_>=groups.keys().cloned().collect();need(keys.len()==4&&catalog.len()==2&&catalog["xy"]!=catalog["xz"],"catalog inventory")?;
 let mut envelopes=vec![];
 for k in &keys{let g=&groups[k];need(g.len()==2&&g[0].2==g[1].2&&g[0].3==g[1].3,"matched browser counters")?;envelopes.push([g[0].0.max(g[1].0),g[0].1.max(g[1].1),g[0].2,g[0].3,*task_peaks[k].iter().max().unwrap()]);}
 let thresholds=[[512*1048576,640*1048576,768*1048576],[2000,3000,4000],[256,320,384]];
 let plan=Plan{instructions:vec![Instruction::Source{id:1},Instruction::Source{id:2},Instruction::Greater{left:0,right:1}],outputs:vec![2]};
 let dispatch=Dispatcher::new(2)?;let cache=ResultCache::new(&plan,8,32)?;let mut table=BTreeMap::new();let mut comparisons=0;
 for (j,lim) in thresholds.iter().enumerate(){for limit in lim{
  let ctx=hash(format!("turing/browser-world-review/v1:{}:{j}:{limit}",a[2]).as_bytes());
  let mut bindings=vec![];let mut values=vec![];
  for (i,k) in keys.iter().enumerate(){
   let mut binding=PinnedBinding::new();let mut val=BTreeMap::new();let g=&groups[k];
   for (z,num) in [envelopes[i][if j==2{4}else{j}],*limit].iter().enumerate(){let id=z as u32+1;let value=SourceValue::Integer(*num as i64);
    binding.insert(id,SourcePin{query_identity:hash(format!("browser/{}/{}/{j}/{id}",k.0,k.1).as_bytes()),version:1,snapshot_id:hash(&bytes),evidence_receipt:hash(format!("{}:{}:{}:{}:{j}:{id}:{num}",g[0].4,g[1].4,g[0].5,g[1].5).as_bytes()),value});val.insert(id,value);}
   bindings.push(binding);values.push(val);
  }
  let d=dispatch.dispatch_pinned(&plan,&bindings,None)?;let c=cache.evaluate(ctx,&values)?;
  need(!c.reused&&c.receipt.verification==Verification::DualEvaluation&&c.receipt.results==d.execution.results,"native parity")?;
  let h=cache.evaluate(ctx,&values)?;need(h.reused&&h.receipt.results==d.execution.results,"cache parity")?;
  for (i,r) in d.execution.results.iter().enumerate(){let fail=envelopes[i][if j==2{4}else{j}]>*limit;need(r[2]==NodeValue::Boolean(fail),"threshold comparison")?;table.insert((i,j,*limit),fail);comparisons+=1;}
 }}
 let mut decisions=vec![];let mut counts=BTreeMap::new();let mut qids=BTreeSet::new();
 for pair in pairs{
  let q=&pair["request"];let wr=&pair["receipt"]["receipt"];
  let qid=hex(&serde_json::to_vec(q)?);let wid=hex(&serde_json::to_vec(wr)?);
  need(qids.insert(qid.clone())&&pair["receipt"]["receipt_sha256"]==wid&&wr["request_sha256"]==qid&&q["world"]=="034-TWO-DEPTH"&&wr["world"]==q["world"]&&q["policy"]==8&&q["catalogs"]==json!(catalog)&&q["input_sha256"]==b["world_input_sha256"]&&wr["input_sha256"]==q["input_sha256"]&&q["execution_authorized"]==false&&wr["execution_authorized"]==false&&wr["source_authenticated"]==false&&wr["status"]=="reviewed"&&wr["admission"]=="HOLD","world receipt context")?;
  let limits:Vec<u64>=arr(q,"limits")?.iter().map(|x|x.as_u64().ok_or("limit")).collect::<Result<_,_>>()?;
  need(limits.len()==6&&arr(wr,"checks")?.len()==4,"world check inventory")?;
  let mut worsts=vec![];let mut original=vec![];
  for (i,k) in keys.iter().enumerate(){
   let c=arr(wr,"checks")?.iter().find(|c|c["layout"]==k.0&&c["mode"]==k.1).ok_or("world candidate")?;
   let w:Vec<u64>=arr(c,"worst")?.iter().map(|x|x.as_u64().ok_or("worst")).collect::<Result<_,_>>()?;
   need(w.len()==6&&w[0]==envelopes[i][2]&&w[2]==envelopes[i][3],"world browser deterministic counters")?;
   let f:Vec<_>=(0..6).filter(|j|w[*j]>limits[*j]).collect();need(c["failed"]==json!(f),"world failure parity")?;
   let rank=(w[0],w[1],w[2],w[3],w[4],k.0.clone(),k.1.clone());
   if f.is_empty(){original.push(rank.clone());}worsts.push((rank,f));
  }
  original.sort();let choose=|v:&Vec<(u64,u64,u64,u64,u64,String,String)>|v.first().map(|x|format!("{}:{}",x.5,x.6)).unwrap_or("hold".into());
  need(wr["review"]==choose(&original),"world rank parity")?;
  for rss in thresholds[0]{for deadline in thresholds[1]{for tasks in thresholds[2]{for scope in ["runtime","dom-required"]{
   let mut eligible=vec![];let mut checks=vec![];
   for (i,k) in keys.iter().enumerate(){
    let failures=[table[&(i,0,rss)],table[&(i,1,deadline)],table[&(i,2,tasks)],scope=="dom-required"&&k.1!="baseline"];
    if worsts[i].1.is_empty()&&!failures.iter().any(|x|*x){eligible.push(worsts[i].0.clone());}
    checks.push(json!({"layout":k.0,"mode":k.1,"node_failed":worsts[i].1,"kernel_failed":failures}));
   }
   eligible.sort();let selected=choose(&eligible);*counts.entry(selected.clone()).or_insert(0)+=1;
   decisions.push(json!({"world_request_sha256":qid,"world_receipt_sha256":wid,"scope":scope,"kernel_memory_review_limit":rss,"service_elapsed_review_limit_ms":deadline,"task_review_limit":tasks,"node_review":wr["review"],"review":selected,"checks":checks,"execution_authorized":false,"admission":"HOLD"}));
  }}}}
 }
 println!("{}",json!({"schema":"turing.native-kernel-world-review.v1","input_sha256":a[2],"decisions":decisions,"counts":counts,"native_comparisons":comparisons,"cache_hits":cache.stats()?.hits,"source_authenticated":false,"execution_authorized":false,"admission":"HOLD"}));Ok(())
}
