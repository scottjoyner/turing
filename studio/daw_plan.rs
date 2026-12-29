//! DAW-003: bounded, canonical little-endian edit-plan format and replay.
//! Asset IDs are externally verified SHA-256 identifiers, not computed here.
#![forbid(unsafe_code)]
#[path = "daw_batch.rs"]
pub mod daw_batch;
use daw_batch::{render_batch, Edit, BatchError};
use daw_batch::daw_core::Region;

pub const MAX_EDITS: usize = 4096;
pub const HEADER: usize = 56;
pub const RECORD: usize = 56;
pub type AssetId = [u8;32];
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Entry { pub start:u64, pub frames:u64, pub fade:u64, pub asset:AssetId }
#[derive(Clone,Debug,PartialEq,Eq)]
pub struct Plan { pub sample_rate:u32, pub source_frames:u64, pub source:AssetId, pub entries:Vec<Entry> }
#[derive(Debug,PartialEq,Eq)]
pub enum Error { Format, Limit, Rate, Bounds, Overlap, Fade, Identity, Shape, Render(BatchError) }

impl Plan {
    pub fn validate(&self)->Result<(),Error> {
        if self.sample_rate < 8000 || self.sample_rate > 192000 {return Err(Error::Rate);}
        if self.entries.len()>MAX_EDITS {return Err(Error::Limit);}
        let mut end=0;
        for e in &self.entries {
            if e.frames==0 {return Err(Error::Bounds);}
            if e.start<end {return Err(Error::Overlap);}
            end=e.start.checked_add(e.frames).ok_or(Error::Bounds)?;
            if end>self.source_frames {return Err(Error::Bounds);}
            if e.fade>e.frames/2 {return Err(Error::Fade);}
        }
        Ok(())
    }
    pub fn encode(&self)->Result<Vec<u8>,Error>{
        self.validate()?;
        let mut b=Vec::with_capacity(HEADER+RECORD*self.entries.len());
        b.extend_from_slice(b"TURDAW01");
        b.extend_from_slice(&self.sample_rate.to_le_bytes());
        b.extend_from_slice(&(self.entries.len() as u32).to_le_bytes());
        b.extend_from_slice(&self.source_frames.to_le_bytes());
        b.extend_from_slice(&self.source);
        for e in &self.entries {
            b.extend_from_slice(&e.start.to_le_bytes());
            b.extend_from_slice(&e.frames.to_le_bytes());
            b.extend_from_slice(&e.fade.to_le_bytes());
            b.extend_from_slice(&e.asset);
        }
        Ok(b)
    }
    pub fn decode(b:&[u8])->Result<Self,Error>{
        if b.len()<HEADER || &b[..8]!=b"TURDAW01" {return Err(Error::Format);}
        let u32at=|i|u32::from_le_bytes(b[i..i+4].try_into().unwrap());
        let u64at=|i|u64::from_le_bytes(b[i..i+8].try_into().unwrap());
        let count=u32at(12) as usize;
        if count>MAX_EDITS {return Err(Error::Limit);}
        if b.len()!=HEADER+RECORD*count {return Err(Error::Format);}
        let mut p=Plan{sample_rate:u32at(8),source_frames:u64at(16),source:b[24..56].try_into().unwrap(),entries:Vec::with_capacity(count)};
        for i in 0..count {
            let o=HEADER+i*RECORD;
            p.entries.push(Entry{start:u64at(o),frames:u64at(o+8),fade:u64at(o+16),asset:b[o+24..o+56].try_into().unwrap()});
        }
        p.validate()?;
        Ok(p)
    }
}
/// A caller-provided asset descriptor. The integration layer must verify IDs
/// against actual canonical PCM bytes before constructing these descriptors.
pub struct Asset<'a> {pub id:AssetId,pub rate:u32,pub pcm:&'a [[f32;2]]}
pub fn replay(p:&Plan,source:&Asset<'_>,replacements:&[Asset<'_>],out:&mut [[f32;2]])->Result<(),Error>{
    p.validate()?;
    if source.id!=p.source {return Err(Error::Identity);}
    if source.rate!=p.sample_rate {return Err(Error::Rate);}
    if source.pcm.len() as u64!=p.source_frames || out.len()!=source.pcm.len() || replacements.len()!=p.entries.len(){return Err(Error::Shape);}
    let mut edits=Vec::with_capacity(p.entries.len());
    for (e,a) in p.entries.iter().zip(replacements){
        if e.asset!=a.id {return Err(Error::Identity);}
        if a.rate!=p.sample_rate {return Err(Error::Rate);}
        if a.pcm.len() as u64!=e.frames {return Err(Error::Shape);}
        edits.push(Edit{region:Region{start:usize::try_from(e.start).map_err(|_|Error::Bounds)?,frames:usize::try_from(e.frames).map_err(|_|Error::Bounds)?,fade:usize::try_from(e.fade).map_err(|_|Error::Bounds)?},replacement:a.pcm});
    }
    render_batch(source.pcm,&edits,out).map_err(Error::Render)
}
#[cfg(test)]
mod tests{
    use super::*;
    fn plan()->Plan{Plan{sample_rate:48000,source_frames:8,source:[1;32],entries:vec![Entry{start:2,frames:2,fade:0,asset:[2;32]},Entry{start:5,frames:2,fade:1,asset:[3;32]}]}}
    #[test] fn canonical(){let p=plan();let b=p.encode().unwrap();assert_eq!(b.len(),168);assert_eq!(Plan::decode(&b).unwrap(),p);assert_eq!(Plan::decode(&b).unwrap().encode().unwrap(),b);}
    #[test] fn every_truncation_rejected(){let b=plan().encode().unwrap();for i in 0..b.len(){assert!(Plan::decode(&b[..i]).is_err());}let mut x=b;x.push(0);assert_eq!(Plan::decode(&x),Err(Error::Format));}
    #[test] fn version_and_count(){let mut b=plan().encode().unwrap();b[7]=b'2';assert_eq!(Plan::decode(&b),Err(Error::Format));b[7]=b'1';b[12..16].copy_from_slice(&4097u32.to_le_bytes());assert_eq!(Plan::decode(&b),Err(Error::Limit));}
    #[test] fn invalid_plans(){let mut p=plan();p.entries[1].start=3;assert_eq!(p.validate(),Err(Error::Overlap));p.entries[1].start=u64::MAX;assert_eq!(p.validate(),Err(Error::Bounds));p=plan();p.entries[1].fade=2;assert_eq!(p.validate(),Err(Error::Fade));p=plan();p.sample_rate=0;assert_eq!(p.validate(),Err(Error::Rate));}
    #[test] fn deterministic_replay(){let p=Plan::decode(&plan().encode().unwrap()).unwrap();let s=[[0.25,-0.25];8];let a=[[1.,-1.];2];let b=[[0.5,0.5];2];let source=Asset{id:[1;32],rate:48000,pcm:&s};let clips=[Asset{id:[2;32],rate:48000,pcm:&a},Asset{id:[3;32],rate:48000,pcm:&b}];let mut o=[[0.;2];8];let mut q=o;replay(&p,&source,&clips,&mut o).unwrap();replay(&p,&source,&clips,&mut q).unwrap();assert_eq!(o.map(|f|f.map(f32::to_bits)),q.map(|f|f.map(f32::to_bits)));assert_eq!(o[..2],s[..2]);assert_eq!(o[2..4],a);assert_eq!(o[4..],s[4..]);}
    #[test] fn mismatched_late_asset_atomic(){let p=plan();let s=[[0.;2];8];let a=[[1.;2];2];let source=Asset{id:[1;32],rate:48000,pcm:&s};let mut clips=[Asset{id:[2;32],rate:48000,pcm:&a},Asset{id:[4;32],rate:48000,pcm:&a}];let mut o=[[9.;2];8];assert_eq!(replay(&p,&source,&clips,&mut o),Err(Error::Identity));clips[1].id=[3;32];clips[1].rate=44100;assert_eq!(replay(&p,&source,&clips,&mut o),Err(Error::Rate));assert_eq!(o,[[9.;2];8]);}
    #[test] fn empty_plan(){let mut p=plan();p.entries.clear();let s=[[0.25,-0.0];8];let a=Asset{id:[1;32],rate:48000,pcm:&s};let mut o=[[9.;2];8];replay(&p,&a,&[],&mut o).unwrap();assert_eq!(o.map(|f|f.map(f32::to_bits)),s.map(|f|f.map(f32::to_bits)));}
}
