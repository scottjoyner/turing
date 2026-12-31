// Test-only, bounded geometry audit. Never a production admission or KV identity.
use sensorgraft::{journal::JournalRevisionAnchor,turing_spatial};
use serde_json::{Value,json};
use sha2::{Sha256,Digest};
use std::{path::Path,io::{Read,Write},fs::{File,OpenOptions},num::NonZeroUsize};
type E=Box<dyn std::error::Error>;
fn need(b:bool,m:&str)->Result<(),E>{if b{Ok(())}else{Err(m.into())}}
fn sha(b:&[u8])->String{Sha256::digest(b).iter().map(|x|format!("{x:02x}")).collect()}
fn read(p:&Path,max:usize)->Result<Vec<u8>,E>{let f=File::open(p)?;need(f.metadata()?.is_file(),"regular file")?;let mut b=Vec::new();f.take(max as u64+1).read_to_end(&mut b)?;need(!b.is_empty()&&b.len()<=max,"file bound")?;Ok(b)}
fn text<'a>(v:&'a Value,k:&str)->Result<&'a str,E>{v[k].as_str().ok_or_else(||format!("missing {k}").into())}
fn num(v:&Value,k:&str)->Result<u64,E>{v[k].as_u64().ok_or_else(||format!("missing {k}").into())}
fn pinned(p:&Path,max:usize,h:&str)->Result<Vec<u8>,E>{let b=read(p,max)?;need(h.len()==64&&sha(&b)==h,"external pin mismatch")?;Ok(b)}
fn record(p:&Path,v:&Value)->Result<String,E>{let b=serde_json::to_vec(v)?;let mut f=OpenOptions::new().write(true).create_new(true).open(p)?;f.write_all(&b)?;f.sync_all()?;File::open(p.parent().ok_or("parent")?)?.sync_all()?;Ok(sha(&b))}
fn host_resources()->Result<(u64,u64),E>{let m=std::fs::read_to_string("/proc/meminfo")?;let get=|k:&str|->Result<u64,E>{let line=m.lines().find(|x|x.starts_with(k)).ok_or("missing memory metric")?;Ok(line.split_whitespace().nth(1).ok_or("metric value")?.parse()?)};Ok((get("MemAvailable:")?,get("SwapFree:")?))}
struct Asset{id:String,bytes:Vec<u8>,digest:String,receipt:Value,bounds:Value}
fn audit(a:&Asset)->Result<Value,&'static str>{
 let b=&a.bytes;if sha(b)!=a.digest||b.len()<12||&b[..8]!=b"TURMESH1"{return Err("asset identity")}
 let n=u32::from_le_bytes(b[8..12].try_into().map_err(|_|"header")?) as usize;
 if n==0||n>2048||12+n>b.len(){return Err("header bound")}
 let h:Value=serde_json::from_slice(&b[12..12+n]).map_err(|_|"header JSON")?;
 let get=|k:&str|h[k].as_u64().ok_or("geometry count");
 let (v,f,i)=(get("vertices")?,get("faces")?,get("indices")?);
 if h["version"]!=1||h["receipt"]!=a.receipt||h["bounds"]!=a.bounds||v>65536||f>32768||i!=f*6||((f==0)!=(v==0))||12+n+6*v as usize+4*i as usize+8*f as usize!=b.len(){return Err("geometry structure")}
 let start=12+n+6*v as usize;
 for c in b[start..start+4*i as usize].chunks_exact(4){if u32::from_le_bytes(c.try_into().map_err(|_|"index")?) as u64>=v{return Err("index bound")}}
 Ok(json!({"id":a.id,"bytes":b.len(),"sha256":a.digest,"vertices":v,"faces":f,"triangles":i/3}))
}
fn main()->Result<(),E>{
 let args:Vec<_>=std::env::args().collect();need(args.len()==5,"usage ROOT POLICY POLICY_SHA OUTPUT")?;
 let root=Path::new(&args[1]);let out=Path::new(&args[4]);need(out.is_dir(),"precreated isolated output")?;
 let p:Value=serde_json::from_slice(&pinned(Path::new(&args[2]),8192,&args[3])?)?;
 need(p["schema"]=="turing.synthetic-seismic-review-policy.v1"&&p["scope"]=="isolated-read-only-geometry-audit"&&p["production_execution_authorized"]==false&&p["scene"]=="large"&&p["storage"]=="localWarm"&&p["requests"]==2&&p["max_assets"]==4&&p["max_bytes"]==100000&&p["max_threads"]==2,"test policy scope")?;
 let host=std::fs::read_to_string("/proc/sys/kernel/hostname")?;need(host.trim()==text(&p,"host")?,"host mismatch")?;
 let advice:Value=serde_json::from_slice(&pinned(&root.join("advice.json"),262144,text(&p,"advice_sha256")?)?)?;
 let review:Value=serde_json::from_slice(&pinned(&root.join("review.json"),16384,text(&p,"review_sha256")?)?)?;
 need(advice["status"]=="PASS"&&advice["admission"]=="HOLD"&&advice["production_execution_authorized"]==false&&review["status"]=="PASS"&&review["admission"]=="HOLD"&&review["production_execution_authorized"]==false&&review["pre_post_exact"]==true&&review["native_output_sha256"]==p["advice_sha256"],"advice/review contract")?;
 let prof=advice["profiles"].as_array().ok_or("profiles")?.iter().find(|x|x["profile"]==p["profile"]).ok_or("profile")?;
 for key in ["host","scene","storage","catalog","source"]{need(prof[key]==p[key],"profile context")?;}
 let case=&prof["cases"][1];need(case["requests"]==2&&case["median_prefers_reuse"]==true&&case["range_prefers_reuse"]==true&&case["observed_range_saving_us"].as_i64().is_some_and(|n|n>0),"economic eligibility")?;
 let shadow=review["profiles"].as_array().ok_or("reviews")?.iter().find(|x|x["scene"]==p["scene"]&&x["storage"]==p["storage"]).ok_or("review profile")?;
 need(shadow["admission"]=="HOLD"&&shadow["execution_authorized"]==false&&shadow["capacity_reserved"]==false&&shadow["resource_hold"]==0,"shadow no authority")?;
 let dir=root.join("input/large");let db=dir.join("spatial.sgj");let before=sha(&read(&db,1000000)?);
 need(review["graph_sha256"]["large"]==before,"historical graph identity")?;
 let anchor:JournalRevisionAnchor=serde_json::from_slice(&pinned(&dir.join("anchor1.json"),4096,text(&p,"anchor_sha256")?)?)?;
 let manifest=turing_spatial::retrieve(&db,&anchor,text(&p,"catalog")?,text(&p,"source")?)?;
 let m:Value=serde_json::from_slice(&manifest)?;let parts=m["partitions"].as_array().ok_or("parts")?;need(parts.len()==4,"asset count")?;
 let mut assets=Vec::new();let mut bytes=0u64;
 for e in parts{
  let id=text(e,"id")?;need(id.len()<=48&&id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-'),"asset id")?;
  let n=num(e,"bytes")?;bytes=bytes.checked_add(n).ok_or("asset total")?;need(bytes<=100000,"asset budget")?;
  let h=text(&e["pin"],"digest")?;let b=pinned(&dir.join(format!("{id}.bin")),n as usize,h)?;need(b.len() as u64==n,"asset length")?;
  assets.push(Asset{id:id.into(),bytes:b,digest:h.into(),receipt:e["pin"]["receipt"].clone(),bounds:e["pin"]["bounds"].clone()});
 }
 need(bytes==num(prof,"asset_bytes")?,"profile bytes")?;
 let (ram,swap)=host_resources()?;need(!(ram<1048576&&swap<1024),"resource hold")?;
 need(seismic_threads::quota().get()>=2,"thread quota")?;
 // A durable, one-shot local test marker. This is not fleet-wide capacity reservation.
 let reservation=record(&out.join("reservation.json"),&json!({"schema":"turing.test-local-reservation.v1","policy_sha256":args[3],"host":host.trim(),"max_threads":2,"assets":4,"asset_bytes":bytes,"available_ram_kib":ram,"swap_free_kib":swap,"scope":"isolated-local-test-only","production_execution_authorized":false,"fleet_capacity_reserved":false}))?;
 seismic_threads::set_share(NonZeroUsize::new(2).unwrap());
 let results=seismic_threads::pool::par_for_results(&assets,audit)?;
 let mut triangles=0u64;for r in &results{triangles+=num(r,"triangles")?;}
 need(triangles==num(&p,"expected_triangles")?&&triangles==num(prof,"triangles")?,"triangle total")?;
 let execution=record(&out.join("execution.json"),&json!({"schema":"turing.test-seismic-execution.v1","reservation_sha256":reservation,"policy_sha256":args[3],"profile":p["profile"],"range_provenance":case["range_provenance"],"native_pool":"seismic_threads::pool::par_for_results","thread_share":seismic_threads::share().get(),"results":results,"triangles":triangles,"production_execution_authorized":false}))?;
 need(sha(&read(&db,1000000)?)==before,"graph changed")?;
 record(&out.join("outcome.json"),&json!({"schema":"turing.test-seismic-outcome.v1","execution_sha256":execution,"reservation_sha256":reservation,"graph_sha256":before,"status":"PASS","assets":4,"triangles":triangles,"asset_bytes":bytes,"production_execution_authorized":false,"admission":"HOLD"}))?;
 println!("PASS 4 native Seismic asset audits, {triangles} triangles, {bytes} bytes; production HOLD");Ok(())
}
