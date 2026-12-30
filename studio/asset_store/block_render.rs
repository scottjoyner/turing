//! Verified, allocation-free block rendering from immutable resident chunks.
//! Preparation scans every referenced asset once per reference; the prepared
//! view borrows the store and plan, so neither can change during rendering.
use super::{AudioStore,Manifest,Error,CHUNK_FRAMES,MAX_FRAMES};
use crate::{daw_plan::Plan,verified_audio::Error as AudioError};
use turing_core::{content_id::{ContentHasher,ContentId},chunk_store::ChunkStore};

pub const MAX_BLOCK_FRAMES:usize=4096;
pub struct Prepared<'a> {store:&'a AudioStore,plan:&'a Plan,source:&'a Manifest}

fn verify(store:&AudioStore,id:&ContentId,m:&Manifest)->Result<(),Error>{
    if m.frames>MAX_FRAMES || m.chunks.len()!=m.frames.div_ceil(CHUNK_FRAMES) ||
       !(8000..=192000).contains(&m.rate){return Err(Error::Identity);}
    let mut h=ContentHasher::new(b"turing.audio.stereo.f32le.v1");
    h.update(&m.rate.to_le_bytes());h.update(&(m.frames as u64).to_le_bytes());
    for (i,c) in m.chunks.iter().enumerate(){
        let b=store.bytes.get(c).ok_or(Error::Missing)?;
        let n=(m.frames-i*CHUNK_FRAMES).min(CHUNK_FRAMES);
        if b.len()!=n*8 || ChunkStore::id(b)!=*c{return Err(Error::Identity);}
        for v in b.chunks_exact(4){
            if !f32::from_le_bytes(v.try_into().unwrap()).is_finite(){return Err(Error::Audio(AudioError::NonFinite));}
        }
        h.update(b);
    }
    if h.finish()!=*id{return Err(Error::Identity);}
    Ok(())
}
fn frame(b:&[u8],i:usize)->[f32;2]{
    let p=i*8;
    [f32::from_le_bytes(b[p..p+4].try_into().unwrap()),f32::from_le_bytes(b[p+4..p+8].try_into().unwrap())]
}
impl AudioStore{
    pub fn prepare_blocks<'a>(&'a self,plan:&'a Plan)->Result<Prepared<'a>,Error>{
        plan.validate().map_err(|e|Error::Audio(AudioError::Plan(e)))?;
        if plan.source_frames>MAX_FRAMES as u64{return Err(Error::Limit);}
        let source=self.assets.get(&plan.source).ok_or(Error::Missing)?;
        if source.rate!=plan.sample_rate || source.frames as u64!=plan.source_frames{return Err(Error::Identity);}
        verify(self,&plan.source,source)?;
        for e in &plan.entries{
            let m=self.assets.get(&e.asset).ok_or(Error::Missing)?;
            if m.rate!=plan.sample_rate || m.frames as u64!=e.frames{return Err(Error::Identity);}
            verify(self,&e.asset,m)?;
        }
        Ok(Prepared{store:self,plan,source})
    }
}
/// Owns the verified immutable project. Preparation happens once, not per block.
pub struct OwnedPrepared {store:AudioStore,plan:Plan}
impl OwnedPrepared {
    pub fn new(store:AudioStore,plan:Plan)->Result<Self,Error>{
        store.prepare_blocks(&plan)?;
        Ok(Self{store,plan})
    }
    pub fn frames(&self)->usize{self.plan.source_frames as usize}
    pub fn sample_rate(&self)->u32{self.plan.sample_rate}
    pub fn render(&self,start:usize,out:&mut [[f32;2]])->Result<(),Error>{
        let source=&self.store.assets[&self.plan.source];
        Prepared{store:&self.store,plan:&self.plan,source}.render(start,out)
    }
}
impl Prepared<'_>{
    pub fn frames(&self)->usize{self.source.frames}
    /// Render a random-access window. No allocation, I/O or hashing after
    /// preparation. Range validation precedes output mutation. The immutable
    /// borrow and verified manifest make internal indexing infallible.
    pub fn render(&self,start:usize,out:&mut [[f32;2]])->Result<(),Error>{
        let end=start.checked_add(out.len()).ok_or(Error::Limit)?;
        if out.len()>MAX_BLOCK_FRAMES || end>self.frames(){return Err(Error::Limit);}
        let mut pos=start;
        while pos<end{
            let chunk=pos/CHUNK_FRAMES;let offset=pos%CHUNK_FRAMES;
            let b=self.store.bytes.get(&self.source.chunks[chunk]).expect("verified source");
            let n=(end-pos).min(b.len()/8-offset);
            for j in 0..n{out[pos-start+j]=frame(b,offset+j);}
            pos+=n;
        }
        let first=self.plan.entries.partition_point(|e|e.start+e.frames<=start as u64);
        for e in &self.plan.entries[first..]{
            let a=e.start as usize;let len=e.frames as usize;let fade=e.fade as usize;
            if a>=end{break;}
            let m=&self.store.assets[&e.asset];
            let mut pos=start.max(a);let stop=end.min(a+len);
            while pos<stop{
                let rel=pos-a;let chunk=rel/CHUNK_FRAMES;let offset=rel%CHUNK_FRAMES;
                let b=self.store.bytes.get(&m.chunks[chunk]).expect("verified replacement");
                let n=(stop-pos).min(b.len()/8-offset);
                for j in 0..n{
                    let i=rel+j;
                    let w=if fade==0{1.0}else{(i.min(len-1-i) as f64/fade as f64).min(1.0)};
                    let r=frame(b,offset+j);let src=out[pos-start+j];
                    out[pos-start+j]=[
                        (src[0] as f64*(1.0-w)+r[0] as f64*w) as f32,
                        (src[1] as f64*(1.0-w)+r[1] as f64*w) as f32
                    ];
                }
                pos+=n;
            }
        }
        Ok(())
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    use crate::daw_plan::Entry;
    fn bits_equal(a:&[[f32;2]],b:&[[f32;2]])->bool{
        a.len()==b.len()&&a.iter().zip(b).all(|(x,y)|x.map(f32::to_bits)==y.map(f32::to_bits))
    }
    #[test] fn random_access_windows_match_full_replay(){
        let n=3*CHUNK_FRAMES+19;
        let s:Vec<_>=(0..n).map(|i|[i as f32/n as f32,-0.0]).collect();
        let a=vec![[0.75,-0.25];CHUNK_FRAMES+9];let b=vec![[f32::MAX,-0.0];17];
        let mut store=AudioStore::new(8*32768,8,4,16);
        let src=store.insert(48000,&s).unwrap();let c=store.insert(48000,&a).unwrap();let d=store.insert(48000,&b).unwrap();
        let p=Plan{sample_rate:48000,source_frames:n as u64,source:src,entries:vec![
            Entry{start:4093,frames:a.len() as u64,fade:2048,asset:c},
            Entry{start:9000,frames:17,fade:0,asset:d}]};
        let mut oracle=vec![[0.;2];n];store.replay(&p,&mut oracle).unwrap();
        let prepared=store.prepare_blocks(&p).unwrap();
        let mut compared=0usize;
        for size in [1,7,127,128,257,1024,4095,4096]{
            for start in (0..n).step_by(size){
                let end=(start+size).min(n);let mut out=vec![[9.;2];end-start];
                prepared.render(start,&mut out).unwrap();assert!(bits_equal(&out,&oracle[start..end]));compared+=out.len();
            }
        }
        for start in [9001,8190,4095,0,n-1,n]{
            let end=(start+128).min(n);let mut out=vec![[9.;2];end-start];
            prepared.render(start,&mut out).unwrap();assert!(bits_equal(&out,&oracle[start..end]));compared+=out.len();
        }
        println!("block oracle frames compared={compared}");
    }
    #[test] fn invalid_window_preserves_output(){
        let mut s=AudioStore::new(64,2,2,2);let id=s.insert(48000,&[[0.25,-0.0];8]).unwrap();
        let p=Plan{sample_rate:48000,source_frames:8,source:id,entries:vec![]};
        let r=s.prepare_blocks(&p).unwrap();let mut out=[[9.;2];2];
        for start in [7,8,usize::MAX]{assert_eq!(r.render(start,&mut out),Err(Error::Limit));assert_eq!(out,[[9.;2];2]);}
        let mut big=vec![[9.;2];MAX_BLOCK_FRAMES+1];assert!(r.render(0,&mut big).is_err());assert!(big.iter().all(|x|*x==[9.;2]));
    }
    #[test] fn missing_or_mismatched_assets_refused_before_render(){
        let mut s=AudioStore::new(256,4,4,4);let src=s.insert(48000,&[[0.25,0.];8]).unwrap();
        let clip=s.insert(44100,&[[0.75,0.];2]).unwrap();
        let mut p=Plan{sample_rate:48000,source_frames:8,source:src,entries:vec![Entry{start:2,frames:2,fade:0,asset:[0;32]}]};
        assert!(matches!(s.prepare_blocks(&p),Err(Error::Missing)));
        p.entries[0].asset=clip;assert!(matches!(s.prepare_blocks(&p),Err(Error::Identity)));
        p.entries.clear();s.assets.get_mut(&src).unwrap().chunks[0]=s.assets[&clip].chunks[0];
        assert!(matches!(s.prepare_blocks(&p),Err(Error::Identity)));
    }
    #[test] fn empty_asset_and_zero_length_window(){
        let mut s=AudioStore::new(0,0,1,0);let id=s.insert(48000,&[]).unwrap();
        let p=Plan{sample_rate:48000,source_frames:0,source:id,entries:vec![]};
        let r=s.prepare_blocks(&p).unwrap();assert_eq!(r.frames(),0);r.render(0,&mut []).unwrap();
    }
}
