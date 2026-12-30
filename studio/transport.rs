//! Bounded single-active-session transport. Ingest and publish are control-plane
//! operations; render uses the existing verified block renderer and fixed output.
use crate::{asset_store::{AudioStore,MAX_FRAMES,block_render::{OwnedPrepared,MAX_BLOCK_FRAMES}},daw_plan::{Plan,HEADER,RECORD,MAX_EDITS}};
use turing_core::content_id::ContentId;

pub const MAX_BYTES:usize=128*1024*1024;
pub const MAX_ASSETS:usize=256;
pub const MAX_PLAN_BYTES:usize=HEADER+RECORD*MAX_EDITS;
#[derive(Debug,PartialEq,Eq)]
pub enum Error{State,Limit,Input,Verify,Stale}
struct Upload{rate:u32,frames:usize,pcm:Vec<[f32;2]>}
struct Draft{store:AudioStore,upload:Option<Upload>,plan:Option<(usize,Vec<u8>)>,last:Option<ContentId>}
impl Draft{
    fn new()->Self{Self{store:AudioStore::new(MAX_BYTES,4096,MAX_ASSETS,8192),upload:None,plan:None,last:None}}
}
pub struct Transport{
    generation:u32,
    draft:Option<Draft>,
    active:Option<OwnedPrepared>,
    out:Box<[[f32;2];MAX_BLOCK_FRAMES]>,
    valid_frames:usize,
}
impl Default for Transport{fn default()->Self{Self::new()}}
impl Transport{
    pub fn new()->Self{Self{generation:0,draft:None,active:None,out:Box::new([[0.;2];MAX_BLOCK_FRAMES]),valid_frames:0}}
    pub fn begin(&mut self){self.draft=Some(Draft::new());}
    pub fn abort(&mut self){self.draft=None;}
    fn draft(&mut self)->Result<&mut Draft,Error>{self.draft.as_mut().ok_or(Error::State)}
    pub fn asset_begin(&mut self,rate:u32,frames:usize)->Result<(),Error>{
        if frames>MAX_FRAMES || !(8000..=192000).contains(&rate){return Err(Error::Limit);}
        let d=self.draft()?;if d.upload.is_some(){return Err(Error::State);}
        d.last=None;d.upload=Some(Upload{rate,frames,pcm:Vec::with_capacity(frames)});Ok(())
    }
    pub fn asset_frame(&mut self,l:u32,r:u32)->Result<(),Error>{
        let u=self.draft()?.upload.as_mut().ok_or(Error::State)?;
        if u.pcm.len()>=u.frames{return Err(Error::Limit);}
        let f=[f32::from_bits(l),f32::from_bits(r)];
        if !f[0].is_finite()||!f[1].is_finite(){return Err(Error::Input);}
        u.pcm.push(f);Ok(())
    }
    /// Append a bounded batch atomically; no partial append on bad samples.
    pub fn asset_frames(&mut self,frames:&[[f32;2]])->Result<(),Error>{
        if frames.is_empty() || frames.len()>MAX_BLOCK_FRAMES{return Err(Error::Limit);}
        let u=self.draft()?.upload.as_mut().ok_or(Error::State)?;
        if frames.len()>u.frames-u.pcm.len(){return Err(Error::Limit);}
        if frames.iter().flatten().any(|v|!v.is_finite()){return Err(Error::Input);}
        u.pcm.extend_from_slice(frames);Ok(())
    }
    pub fn asset_commit(&mut self)->Result<ContentId,Error>{
        let d=self.draft()?;
        let u=d.upload.as_ref().ok_or(Error::State)?;
        if u.pcm.len()!=u.frames{return Err(Error::Input);}
        let id=d.store.insert(u.rate,&u.pcm).map_err(|_|Error::Verify)?;
        d.upload=None;d.last=Some(id);Ok(id)
    }
    pub fn last_id(&self)->Option<ContentId>{self.draft.as_ref()?.last}
    pub fn plan_begin(&mut self,len:usize)->Result<(),Error>{
        if !(HEADER..=MAX_PLAN_BYTES).contains(&len){return Err(Error::Limit);}
        self.draft()?.plan=Some((len,Vec::with_capacity(len)));Ok(())
    }
    pub fn plan_byte(&mut self,b:u32)->Result<(),Error>{
        let (len,bytes)=self.draft()?.plan.as_mut().ok_or(Error::State)?;
        if b>255 || bytes.len()>=*len{return Err(Error::Input);}
        bytes.push(b as u8);Ok(())
    }
    /// Invalid or incomplete publication preserves the previous active project.
    /// A completed plan that fails content verification consumes the draft.
    pub fn publish(&mut self)->Result<u32,Error>{
        let next=self.generation.checked_add(1).ok_or(Error::Limit)?;
        let d=self.draft.as_ref().ok_or(Error::State)?;
        if d.upload.is_some(){return Err(Error::State);}
        let (len,bytes)=d.plan.as_ref().ok_or(Error::State)?;
        if bytes.len()!=*len{return Err(Error::Input);}
        let plan=Plan::decode(bytes).map_err(|_|Error::Input)?;
        let d=self.draft.take().unwrap();
        let prepared=OwnedPrepared::new(d.store,plan).map_err(|_|Error::Verify)?;
        self.active=Some(prepared);self.generation=next;self.valid_frames=0;
        Ok(next)
    }
    fn active(&self,g:u32)->Result<&OwnedPrepared,Error>{
        if g==0 || g!=self.generation{return Err(Error::Stale);}
        self.active.as_ref().ok_or(Error::Stale)
    }
    pub fn frames(&self,g:u32)->Result<usize,Error>{Ok(self.active(g)?.frames())}
    pub fn sample_rate(&self,g:u32)->Result<u32,Error>{Ok(self.active(g)?.sample_rate())}
    pub fn close(&mut self,g:u32)->Result<(),Error>{self.active(g)?;self.active=None;self.valid_frames=0;Ok(())}
    pub fn render(&mut self,g:u32,start:usize,len:usize)->Result<(),Error>{
        self.valid_frames=0;
        self.active(g)?;
        if len==0 || len>MAX_BLOCK_FRAMES{return Err(Error::Limit);}
        self.active.as_ref().unwrap().render(start,&mut self.out[..len]).map_err(|_|Error::Limit)?;
        self.valid_frames=len;Ok(())
    }
    pub fn output(&self,g:u32)->Result<&[[f32;2]],Error>{
        self.active(g)?;
        if self.valid_frames==0{return Err(Error::State);}
        Ok(&self.out[..self.valid_frames])
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    fn upload(t:&mut Transport,pcm:&[[f32;2]])->ContentId{
        t.asset_begin(48000,pcm.len()).unwrap();
        for f in pcm{t.asset_frame(f[0].to_bits(),f[1].to_bits()).unwrap();}
        t.asset_commit().unwrap()
    }
    fn plan(t:&mut Transport,p:Plan){
        let b=p.encode().unwrap();t.plan_begin(b.len()).unwrap();for x in b{t.plan_byte(x as u32).unwrap();}
    }
    #[test] fn lifecycle_failed_publish_preserves_active(){
        let mut t=Transport::new();t.begin();let id=upload(&mut t,&[[0.25,-0.0];8]);
        let p=Plan{sample_rate:48000,source_frames:8,source:id,entries:vec![]};
        plan(&mut t,p.clone());let g=t.publish().unwrap();
        t.render(g,0,8).unwrap();assert_eq!(t.output(g).unwrap()[0].map(f32::to_bits),[0.25f32.to_bits(),(-0.0f32).to_bits()]);
        t.begin();plan(&mut t,p);assert_eq!(t.publish(),Err(Error::Verify));
        t.render(g,1,2).unwrap();assert_eq!(t.output(g).unwrap().len(),2);
        t.begin();let id=upload(&mut t,&[[0.5,0.25];4]);plan(&mut t,Plan{sample_rate:48000,source_frames:4,source:id,entries:vec![]});
        let g2=t.publish().unwrap();assert!(g2>g);assert_eq!(t.render(g,0,1),Err(Error::Stale));assert!(t.output(g).is_err());
        t.render(g2,3,2).unwrap_err();assert!(t.output(g2).is_err());
        t.close(g2).unwrap();assert!(t.render(g2,0,1).is_err());
    }
    #[test] fn bulk_append_is_atomic(){
        let mut t=Transport::new();t.begin();t.asset_begin(48000,2).unwrap();
        assert_eq!(t.asset_frames(&[[0.25,0.0],[f32::NAN,0.0]]),Err(Error::Input));
        assert_eq!(t.asset_frames(&[[0.;2];3]),Err(Error::Limit));
        t.asset_frames(&[[0.25,-0.0],[0.5,-0.25]]).unwrap();
        let id=t.asset_commit().unwrap();
        assert_eq!(id,crate::verified_audio::audio_id(48000,&[[0.25,-0.0],[0.5,-0.25]]).unwrap());
    }
    #[test] fn bounded_and_incomplete_ingest(){
        let mut t=Transport::new();assert_eq!(t.publish(),Err(Error::State));t.begin();
        assert_eq!(t.asset_begin(48000,MAX_FRAMES+1),Err(Error::Limit));
        t.asset_begin(48000,1).unwrap();assert_eq!(t.asset_frame(f32::NAN.to_bits(),0),Err(Error::Input));
        assert_eq!(t.asset_commit(),Err(Error::Input));t.asset_frame(0,0).unwrap();assert_eq!(t.asset_frame(0,0),Err(Error::Limit));
        t.asset_commit().unwrap();assert_eq!(t.plan_begin(MAX_PLAN_BYTES+1),Err(Error::Limit));t.plan_begin(56).unwrap();assert_eq!(t.plan_byte(256),Err(Error::Input));assert_eq!(t.publish(),Err(Error::Input));t.abort();assert_eq!(t.publish(),Err(Error::State));
    }
}
