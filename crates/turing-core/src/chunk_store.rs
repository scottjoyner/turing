//! Bounded in-memory content-addressed bytes, shared by Turing products.
use crate::content_id::{ContentHasher, ContentId};
use std::collections::BTreeMap;

pub const MAX_CHUNK: usize = 32768;
pub const MAX_BATCH: usize = 4096;
#[derive(Debug, PartialEq, Eq)]
pub enum Error { Limit, Collision }

pub struct ChunkStore {
    chunks: BTreeMap<ContentId, Box<[u8]>>,
    bytes: usize,
    max_bytes: usize,
    max_chunks: usize,
}
impl ChunkStore {
    pub fn new(max_bytes:usize,max_chunks:usize)->Self {
        Self{chunks:BTreeMap::new(),bytes:0,max_bytes,max_chunks}
    }
    pub fn bytes(&self)->usize { self.bytes }
    pub fn count(&self)->usize { self.chunks.len() }
    pub fn get(&self,id:&ContentId)->Option<&[u8]> {self.chunks.get(id).map(|b|b.as_ref())}
    pub fn id(bytes:&[u8])->ContentId {
        let mut h=ContentHasher::new(b"turing.chunk.bytes.v1");
        h.update(bytes);h.finish()
    }
    /// All limit and collision checks precede mutation. Allocation failure is
    /// outside this logical transaction contract. Byte budget excludes metadata.
    pub fn insert_batch(&mut self, chunks:&[&[u8]])->Result<Vec<ContentId>,Error>{
        if chunks.len()>MAX_BATCH {return Err(Error::Limit);}
        let mut fresh=BTreeMap::<ContentId,&[u8]>::new();
        let mut ids=Vec::with_capacity(chunks.len());
        let mut bytes=self.bytes;
        for &chunk in chunks {
            if chunk.is_empty() || chunk.len()>MAX_CHUNK {return Err(Error::Limit);}
            let id=Self::id(chunk);
            if let Some(old)=self.get(&id).or_else(||fresh.get(&id).copied()) {
                if old!=chunk {return Err(Error::Collision);}
            } else {
                bytes=bytes.checked_add(chunk.len()).ok_or(Error::Limit)?;
                if bytes>self.max_bytes || self.chunks.len().checked_add(fresh.len()).and_then(|n|n.checked_add(1)).ok_or(Error::Limit)?>self.max_chunks {return Err(Error::Limit);}
                fresh.insert(id,chunk);
            }
            ids.push(id);
        }
        for (id,chunk) in fresh {self.chunks.insert(id,chunk.into());}
        self.bytes=bytes;
        Ok(ids)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn dedup_and_atomic_limit(){
        let mut s=ChunkStore::new(6,2);
        let ids=s.insert_batch(&[b"abc",b"abc"]).unwrap();
        assert_eq!(ids[0],ids[1]);assert_eq!(s.bytes(),3);
        assert_eq!(s.insert_batch(&[b"def",b"ghi"]),Err(Error::Limit));
        assert_eq!((s.count(),s.bytes()),(1,3));assert!(s.get(&ChunkStore::id(b"def")).is_none());
        s.insert_batch(&[b"def"]).unwrap();assert_eq!(s.bytes(),6);
        assert_eq!(s.get(&ids[0]),Some(&b"abc"[..]));
    }
    #[test] fn invalid_chunk_rejects_entire_batch(){
        let mut s=ChunkStore::new(100000,10);
        assert_eq!(s.insert_batch(&[b"valid",b""]),Err(Error::Limit));assert_eq!(s.count(),0);
        assert_eq!(s.insert_batch(&[&vec![0;MAX_CHUNK+1]]),Err(Error::Limit));assert_eq!(s.bytes(),0);
    }
}
