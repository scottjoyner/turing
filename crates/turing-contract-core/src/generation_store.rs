//! POC 002E: single-process crash-safe generation high-water record.
//! Caller must serialize access across processes and protect this file from rollback.
use std::{fs::{self,OpenOptions},io::{self,Write},path::Path};
pub fn read_generation(path:&Path)->io::Result<u64>{
 match fs::read_to_string(path){
  Ok(s)=>{
   let digits=s.strip_prefix("TURING-GEN-V1:").and_then(|x|x.strip_suffix("\n"))
    .ok_or_else(||io::Error::new(io::ErrorKind::InvalidData,"bad format"))?;
   digits.parse::<u64>().map_err(|_|io::Error::new(io::ErrorKind::InvalidData,"bad generation"))
  }
  Err(e) if e.kind()==io::ErrorKind::NotFound=>Ok(0),
  Err(e)=>Err(e),
 }
}
/// Atomically replace local record, fsync file and parent directory.
/// This is NOT a cross-process compare-and-swap or anti-rollback security boundary.
pub fn advance(path:&Path, expected:u64, next:u64)->io::Result<()>{
 if next<=expected {return Err(io::Error::new(io::ErrorKind::InvalidInput,"nonincreasing"))}
 if read_generation(path)?!=expected{return Err(io::Error::new(io::ErrorKind::Other,"stale state"))}
 let tmp=path.with_extension("generation.tmp");
 let mut f=OpenOptions::new().write(true).create_new(true).open(&tmp)?;
 let result=(||{write!(f,"TURING-GEN-V1:{}\n",next)?;f.sync_all()?;fs::rename(&tmp,path)?;
  if let Some(parent)=path.parent(){fs::File::open(parent)?.sync_all()?;} Ok(())})();
 if result.is_err(){let _=fs::remove_file(&tmp);}
 result
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn restart_and_stale(){
  let d=std::env::temp_dir().join(format!("turing-gen-{}",std::process::id()));
  fs::create_dir_all(&d).unwrap();let p=d.join("state");
  let _=fs::remove_file(&p);let _=fs::remove_file(p.with_extension("generation.tmp"));
  assert_eq!(read_generation(&p).unwrap(),0);
  advance(&p,0,4).unwrap();assert_eq!(read_generation(&p).unwrap(),4);
  assert!(advance(&p,0,5).is_err());
  assert!(advance(&p,4,4).is_err());
  advance(&p,4,5).unwrap();assert_eq!(read_generation(&p).unwrap(),5);
  fs::remove_dir_all(d).unwrap();
 }
}
