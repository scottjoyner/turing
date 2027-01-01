// Pure bounded native accounting; input custody and source authentication are separate.
use std::io::{self,Read};
type R<T>=Result<T,String>;
fn need(ok:bool,msg:&str)->R<()>{if ok{Ok(())}else{Err(msg.into())}}
fn num<'a,T:std::str::FromStr>(it:&mut impl Iterator<Item=&'a str>)->R<T>{it.next().ok_or("missing field".to_owned())?.parse().map_err(|_|"invalid field".into())}
#[derive(Clone)]struct Region{lo:[i64;3],hi:[i64;3],bytes:u64,v:u64,f:u64,p:u64}
fn run(input:&str)->R<String>{
 need(input.len()<=65536,"input size")?;
 let mut it=input.split_whitespace();
 let n:usize=num(&mut it)?;let cap:usize=num(&mut it)?;let retain:u8=num(&mut it)?;let budget:u64=num(&mut it)?;let max:u64=num(&mut it)?;let count:usize=num(&mut it)?;
 need((1..=32).contains(&n)&&(1..=8).contains(&cap)&&retain<=1&&budget<=1500000&&(retain==1||budget==0)&&(1..=6000000).contains(&max)&&count<=63,"policy")?;
 let mut e=vec![];
 for _ in 0..n{
  let lo=[num(&mut it)?,num(&mut it)?,num(&mut it)?];let hi=[num(&mut it)?,num(&mut it)?,num(&mut it)?];
  let (bytes,v,f,p):(u64,u64,u64,u64)=(num(&mut it)?,num(&mut it)?,num(&mut it)?,num(&mut it)?);
  need((0..3).all(|k|(-2176..=2176).contains(&lo[k])&&(-2176..=2176).contains(&hi[k])&&lo[k]<hi[k]),"bounds")?;
  need((12..=1500000).contains(&bytes)&&v<=65536&&f<=32768&&p==6*v+32*f&&p<=bytes,"metadata arithmetic")?;
  let r=Region{lo,hi,bytes,v,f,p};
  need(e.iter().all(|a:&Region|!(0..3).all(|k|a.lo[k]<r.hi[k]&&r.lo[k]<a.hi[k])),"overlap")?;e.push(r);
 }
 let mut actions=Vec::with_capacity(count);for _ in 0..count{let a:u8=num(&mut it)?;need(a<=6,"trajectory")?;actions.push(a);}
 need(it.next().is_none(),"trailing input")?;
 let sum=|ids:&[usize],field:u8|->u64{ids.iter().map(|&i|match field{0=>e[i].p,1=>e[i].bytes,2=>e[i].v,_=>e[i].f}).sum()};
 let(mut x,mut z,mut yaw)=(0i64,0i64,0i64);let mut resident:Vec<usize>=vec![];let mut cache:Vec<usize>=vec![];let mut out=String::new();
 for action in std::iter::once(7).chain(actions){
  match action{0=>x-=1,1=>x+=1,2=>z+=1,3=>z-=1,4=>yaw-=1,5=>yaw+=1,6=>{x=0;z=0;yaw=0;},_=>{}}
  x=x.clamp(-8,8);z=z.clamp(-4,4);yaw=yaw.clamp(-3,3);
  let mut rank:Vec<usize>=(0..n).collect();rank.sort_by_key(|&i|{let a=&e[i];let dx=(a.lo[0]-x).max(0).max(x-a.hi[0]);let dz=(a.lo[2]-z).max(0).max(z-a.hi[2]);(dx*dx+dz*dz,i)});
  let mut ids=vec![];let mut encoded=0;
  for i in rank{if ids.len()==cap||encoded+e[i].bytes>1500000{break;}encoded+=e[i].bytes;ids.push(i);}
  need(!ids.is_empty(),"resident byte budget")?;ids.sort_unstable();
  let same=resident==ids;let missing:Vec<_>=ids.iter().copied().filter(|i|!resident.contains(i)&&!cache.contains(i)).collect();
  let prior=2*sum(&resident,0)+sum(&cache,0);let added=sum(&missing,0);let combined=sum(&ids,0);
  need(sum(&ids,2)<=65536&&sum(&ids,3)<=32768,"combined geometry")?;
  let staging=prior+if same{0}else{added+combined};
  let upper=prior+if same{0}else{sum(&missing,1)+ids.iter().map(|i|if missing.contains(i){e[*i].bytes}else{e[*i].p}).sum::<u64>()};
  need(staging<=upper&&upper<=max&&2*combined<=max,"staging budget")?;
  let hits=ids.iter().filter(|i|cache.contains(i)).count();
  let mut next:Vec<usize>=if retain==1{cache.iter().chain(&resident).copied().filter(|i|!ids.contains(i)).collect()}else{vec![]};
  while sum(&next,0)>budget.min(max-2*combined){next.remove(0);}
  let list=ids.iter().map(|i|i.to_string()).collect::<Vec<_>>().join(",");
  out.push_str(&format!("{x} {z} {yaw} {list} {} {} {added} {hits} {} {staging} {upper}\n",missing.len(),sum(&missing,1),sum(&next,0)));
  resident=ids;cache=next;
 }
 Ok(out)
}
fn main(){let mut s=String::new();let r=io::stdin().take(65537).read_to_string(&mut s).map_err(|e|e.to_string()).and_then(|_|run(&s));match r{Ok(v)=>print!("{v}"),Err(e)=>{eprintln!("{e}");std::process::exit(1);}}}
