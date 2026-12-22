//! POC 002B deterministic bounded contract encoding. NOT a signature or trust decision.
#![forbid(unsafe_code)]
#[derive(Debug, PartialEq, Eq)]
pub enum Error { Bounds, Empty, Duplicate, Unsorted }
pub struct Contract<'a> {
 pub schema:u16, pub component:&'a str, pub issuer:&'a str, pub audience:&'a str,
 pub generation:u64, pub graph_namespace:&'a str, pub graph_revision:u64,
 pub capabilities:&'a [&'a str],
}
fn field(out:&mut Vec<u8>, s:&str)->Result<(),Error>{
 if s.is_empty(){return Err(Error::Empty)}
 if s.len()>128{return Err(Error::Bounds)}
 out.extend_from_slice(&(s.len() as u16).to_be_bytes());
 out.extend_from_slice(s.as_bytes());Ok(())
}
/// Domain-separated, length-prefixed, big-endian, ordered fields. No JSON ambiguity.
pub fn encode(c:&Contract<'_>)->Result<Vec<u8>,Error>{
 if c.capabilities.len()>32{return Err(Error::Bounds)}
 for pair in c.capabilities.windows(2) {
  if pair[0]==pair[1]{return Err(Error::Duplicate)}
  if pair[0]>pair[1]{return Err(Error::Unsorted)}
 }
 let mut out=b"TURING-CONTRACT\0V1\0".to_vec();
 out.extend_from_slice(&c.schema.to_be_bytes());
 field(&mut out,c.component)?;field(&mut out,c.issuer)?;field(&mut out,c.audience)?;
 out.extend_from_slice(&c.generation.to_be_bytes());
 field(&mut out,c.graph_namespace)?;
 out.extend_from_slice(&c.graph_revision.to_be_bytes());
 out.extend_from_slice(&(c.capabilities.len() as u16).to_be_bytes());
 for cap in c.capabilities {field(&mut out,cap)?}
 Ok(out)
}
#[cfg(test)]
mod tests{
 use super::*;
 fn fixture()->Contract<'static>{Contract{schema:1,component:"renderer",issuer:"node-a",audience:"world-a",generation:4,graph_namespace:"world-a",graph_revision:2,capabilities:&["graph.read","world.render"]}}
 #[test]fn stable(){assert_eq!(encode(&fixture()),encode(&fixture()));}
 #[test]fn domain(){assert!(encode(&fixture()).unwrap().starts_with(b"TURING-CONTRACT\0V1\0"));}
 #[test]fn generation_changes(){let mut b=fixture();b.generation=5;assert_ne!(encode(&fixture()),encode(&b));}
 #[test]fn audience_changes(){let mut b=fixture();b.audience="world-b";assert_ne!(encode(&fixture()),encode(&b));}
 #[test]fn reject_unsorted(){let mut b=fixture();b.capabilities=&["world.render","graph.read"];assert_eq!(encode(&b),Err(Error::Unsorted));}
 #[test]fn reject_duplicate(){let mut b=fixture();b.capabilities=&["graph.read","graph.read"];assert_eq!(encode(&b),Err(Error::Duplicate));}
 #[test]fn reject_empty(){let mut b=fixture();b.issuer="";assert_eq!(encode(&b),Err(Error::Empty));}
 #[test]fn reject_overlong(){let mut b=fixture();let long="x".repeat(129);b.component=&long;assert_eq!(encode(&b),Err(Error::Bounds));}
}
