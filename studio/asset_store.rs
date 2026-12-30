//! Immutable audio manifests over the shared Core chunk store.
use std::collections::BTreeMap;
use turing_core::{chunk_store::{ChunkStore,MAX_BATCH,MAX_CHUNK},content_id::ContentId};
use crate::{daw_plan::{Plan,Asset},verified_audio::{audio_id,verified_replay}};

pub const CHUNK_FRAMES:usize=MAX_CHUNK/8;
pub const MAX_FRAMES:usize=MAX_BATCH*CHUNK_FRAMES;
#[derive(Debug,PartialEq,Eq)]
pub enum Error { Limit, Missing, Identity, Audio(crate::verified_audio::Error), Store(turing_core::chunk_store::Error) }
struct Manifest {rate:u32,frames:usize,chunks:Vec<ContentId>}
pub struct AudioStore {
    bytes:ChunkStore,
    assets:BTreeMap<ContentId,Manifest>,
    max_assets:usize,
    max_refs:usize,
    refs:usize,
}
impl AudioStore {
    pub fn new(max_bytes:usize,max_chunks:usize,max_assets:usize,max_refs:usize)->Self {
        Self{bytes:ChunkStore::new(max_bytes,max_chunks),assets:BTreeMap::new(),max_assets,max_refs,refs:0}
    }
    pub fn stored_bytes(&self)->usize{self.bytes.bytes()}
    pub fn chunk_count(&self)->usize{self.bytes.count()}
    pub fn asset_count(&self)->usize{self.assets.len()}
    /// Fixed boundaries enable reuse of aligned unchanged PCM. All new
    /// chunks and manifest references are admitted before publishing an asset.
    pub fn insert(&mut self,rate:u32,pcm:&[[f32;2]])->Result<ContentId,Error>{
        if pcm.len()>MAX_FRAMES {return Err(Error::Limit);}
        let id=audio_id(rate,pcm).map_err(Error::Audio)?;
        if self.assets.contains_key(&id){return Ok(id);}
        let refs=pcm.len().div_ceil(CHUNK_FRAMES);
        let total_refs=self.refs.checked_add(refs).ok_or(Error::Limit)?;
        if self.assets.len()>=self.max_assets || total_refs>self.max_refs {return Err(Error::Limit);}
        let blocks:Vec<Vec<u8>>=pcm.chunks(CHUNK_FRAMES).map(|frames|{
            let mut b=Vec::with_capacity(frames.len()*8);
            for f in frames {for v in f {b.extend_from_slice(&v.to_bits().to_le_bytes());}}
            b
        }).collect();
        let slices:Vec<&[u8]>=blocks.iter().map(Vec::as_slice).collect();
        let chunks=self.bytes.insert_batch(&slices).map_err(Error::Store)?;
        self.assets.insert(id,Manifest{rate,frames:pcm.len(),chunks});
        self.refs=total_refs;Ok(id)
    }
    pub fn restore(&self,id:&ContentId)->Result<(u32,Vec<[f32;2]>),Error>{
        let m=self.assets.get(id).ok_or(Error::Missing)?;
        let mut out=Vec::with_capacity(m.frames);
        for cid in &m.chunks {
            let b=self.bytes.get(cid).ok_or(Error::Missing)?;
            if b.len()%8!=0 || ChunkStore::id(b)!=*cid {return Err(Error::Identity);}
            for f in b.chunks_exact(8) {
                out.push([f32::from_le_bytes(f[..4].try_into().unwrap()),f32::from_le_bytes(f[4..].try_into().unwrap())]);
            }
        }
        if out.len()!=m.frames || audio_id(m.rate,&out).map_err(Error::Audio)?!=*id {return Err(Error::Identity);}
        Ok((m.rate,out))
    }
    /// Actual renderer consumer. Plan bounds and manifest dimensions are
    /// checked before allocating audio; total replacement frames <= source.
    pub fn replay(&self,plan:&Plan,out:&mut [[f32;2]])->Result<(),Error>{
        plan.validate().map_err(|e|Error::Audio(crate::verified_audio::Error::Plan(e)))?;
        if plan.source_frames>MAX_FRAMES as u64 || out.len() as u64!=plan.source_frames {return Err(Error::Limit);}
        let source=self.assets.get(&plan.source).ok_or(Error::Missing)?;
        if source.rate!=plan.sample_rate || source.frames as u64!=plan.source_frames {return Err(Error::Identity);}
        for e in &plan.entries {
            let m=self.assets.get(&e.asset).ok_or(Error::Missing)?;
            if m.rate!=plan.sample_rate || m.frames as u64!=e.frames {return Err(Error::Identity);}
        }
        let (rate,pcm)=self.restore(&plan.source)?;
        let replacements:Vec<_>=plan.entries.iter().map(|e|self.restore(&e.asset)).collect::<Result<_,_>>()?;
        let assets:Vec<_>=plan.entries.iter().zip(&replacements).map(|(e,(r,p))|Asset{id:e.asset,rate:*r,pcm:p}).collect();
        verified_replay(plan,&Asset{id:plan.source,rate,pcm:&pcm},&assets,out).map_err(Error::Audio)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::daw_plan::Entry;
    #[test] fn unchanged_chunks_reused_and_restored(){
        let mut s=AudioStore::new(3*MAX_CHUNK,3,4,8);
        let mut a=vec![[0.25,-0.0];2*CHUNK_FRAMES];
        a[CHUNK_FRAMES]=[0.5,-0.5];
        let id=s.insert(48000,&a).unwrap();
        assert_eq!(s.stored_bytes(),2*MAX_CHUNK);
        let mut b=a.clone();b[CHUNK_FRAMES+1]=[0.75,-0.5];
        let id2=s.insert(48000,&b).unwrap();
        assert_ne!(id,id2);assert_eq!(s.stored_bytes(),3*MAX_CHUNK);
        assert_eq!(s.insert(48000,&b).unwrap(),id2);assert_eq!(s.asset_count(),2);
        let (_,restored)=s.restore(&id2).unwrap();
        assert!(b.iter().zip(restored).all(|(x,y)|x.map(f32::to_bits)==y.map(f32::to_bits)));
    }
    #[test] fn capacity_refusal_no_partial_asset(){
        let mut s=AudioStore::new(MAX_CHUNK,1,3,4);
        let mut a=vec![[0.25,0.0];2*CHUNK_FRAMES];a[CHUNK_FRAMES]=[0.5,0.0];
        assert!(s.insert(48000,&a).is_err());assert_eq!((s.asset_count(),s.chunk_count(),s.stored_bytes()),(0,0,0));
        let mut s=AudioStore::new(2*MAX_CHUNK,2,3,1);
        assert_eq!(s.insert(48000,&a),Err(Error::Limit));assert_eq!(s.chunk_count(),0);
    }
    #[test] fn consumer_replays_and_missing_asset_preserves_output(){
        let mut s=AudioStore::new(1024,8,8,8);
        let a=[[0.25,-0.0];8];let b=[[0.5,-0.5];2];
        let src=s.insert(48000,&a).unwrap();let clip=s.insert(48000,&b).unwrap();
        let mut p=Plan{sample_rate:48000,source_frames:8,source:src,entries:vec![Entry{start:2,frames:2,fade:0,asset:[9;32]}]};
        let mut out=[[9.;2];8];assert_eq!(s.replay(&p,&mut out),Err(Error::Missing));assert_eq!(out,[[9.;2];8]);
        p.entries[0].asset=clip;s.replay(&p,&mut out).unwrap();assert_eq!(out[2..4],b);assert_eq!(out[..2],a[..2]);assert_eq!(out[4..],a[4..]);
    }
    #[test] fn invalid_audio_is_not_published(){
        let mut s=AudioStore::new(1024,8,8,8);
        assert!(s.insert(48000,&[[f32::NAN,0.]]).is_err());assert_eq!(s.asset_count(),0);
        assert!(s.insert(0,&[[0.,0.]]).is_err());assert_eq!(s.stored_bytes(),0);
    }
    #[test] fn full_length_synthetic_revision_reuse(){
        let frames=CHUNK_FRAMES*256;
        let a:Vec<[f32;2]>=(0..frames).map(|i|[(i as f32)/(frames as f32),-0.25]).collect();
        let mut b=a.clone();b[CHUNK_FRAMES*7+1]=[0.75,-0.5];
        let mut s=AudioStore::new(257*MAX_CHUNK,257,2,512);
        let first=s.insert(48000,&a).unwrap();let second=s.insert(48000,&b).unwrap();
        assert_ne!(first,second);assert_eq!(s.chunk_count(),257);
        assert_eq!(s.stored_bytes(),257*MAX_CHUNK);
        let (_,r)=s.restore(&second).unwrap();assert_eq!(r,b);
        println!("synthetic revision: logical_bytes={} stored_bytes={} new_chunk_bytes={}",frames*8*2,s.stored_bytes(),MAX_CHUNK);
    }
}

// Filesystem adapter is native-only; the manifest codec remains portable.
pub mod durable;

pub mod block_render;
