//! Canonical immutable audio manifests and a native local filesystem adapter.
//! Directory must be owned by the application; not a hostile filesystem boundary.
use super::{Manifest, CHUNK_FRAMES, MAX_FRAMES};
use turing_core::content_id::ContentId;

const HEADER:usize=56;
const RECORD:usize=32;
#[derive(Debug,PartialEq,Eq)]
pub enum CodecError { Format, Limit, Rate, Shape }

fn encode(id:&ContentId,m:&Manifest)->Result<Vec<u8>,CodecError>{
    if !(8000..=192000).contains(&m.rate){return Err(CodecError::Rate);}
    if m.frames>MAX_FRAMES {return Err(CodecError::Limit);}
    if m.chunks.len()!=m.frames.div_ceil(CHUNK_FRAMES){return Err(CodecError::Shape);}
    let mut b=Vec::with_capacity(HEADER+RECORD*m.chunks.len());
    b.extend_from_slice(b"TURAUD01");
    b.extend_from_slice(&m.rate.to_le_bytes());
    b.extend_from_slice(&(m.chunks.len() as u32).to_le_bytes());
    b.extend_from_slice(&(m.frames as u64).to_le_bytes());
    b.extend_from_slice(id);
    for c in &m.chunks {b.extend_from_slice(c);}
    Ok(b)
}
fn decode(b:&[u8])->Result<(ContentId,Manifest),CodecError>{
    if b.len()<HEADER || &b[..8]!=b"TURAUD01"{return Err(CodecError::Format);}
    let rate=u32::from_le_bytes(b[8..12].try_into().unwrap());
    let count=u32::from_le_bytes(b[12..16].try_into().unwrap()) as usize;
    let frames=u64::from_le_bytes(b[16..24].try_into().unwrap());
    if frames>MAX_FRAMES as u64 || count>MAX_FRAMES/CHUNK_FRAMES {return Err(CodecError::Limit);}
    if !(8000..=192000).contains(&rate){return Err(CodecError::Rate);}
    if count!=(frames as usize).div_ceil(CHUNK_FRAMES){return Err(CodecError::Shape);}
    if b.len()!=HEADER+RECORD*count {return Err(CodecError::Format);}
    let id=b[24..56].try_into().unwrap();
    let chunks=b[HEADER..].chunks_exact(RECORD).map(|x|x.try_into().unwrap()).collect();
    Ok((id,Manifest{rate,frames:frames as usize,chunks}))
}

#[cfg(not(target_arch="wasm32"))]
pub mod native {
    use super::*;
    use crate::asset_store::{AudioStore, Error as StoreError};
    use crate::verified_audio::audio_id;
    use turing_core::chunk_store::{ChunkStore,MAX_CHUNK};
    use std::{fs::{self,File,OpenOptions},io::{self,Read,Write},path::{Path,PathBuf},sync::atomic::{AtomicU64,Ordering}};
    static TEMP:AtomicU64=AtomicU64::new(0);
    #[derive(Debug)]
    pub enum Error { Io(io::Error), Codec(CodecError), Store(StoreError), Identity, Limit }
    impl From<io::Error> for Error {fn from(e:io::Error)->Self{Self::Io(e)}}
    impl From<CodecError> for Error {fn from(e:CodecError)->Self{Self::Codec(e)}}
    fn name(id:&ContentId)->String{id.iter().map(|x|format!("{x:02x}")).collect()}
    fn bounded_read(path:&Path,max:usize)->Result<Vec<u8>,Error>{
        let mut out=Vec::new();
        File::open(path)?.take(max as u64+1).read_to_end(&mut out)?;
        if out.len()>max{return Err(Error::Limit);}
        Ok(out)
    }
    /// Publish immutable object without replacing an existing path. Temp file
    /// and final object share a directory. On supported local filesystems,
    /// sync file before link and sync parent before returning success.
    /// Failed saves may leave unreachable chunks; never publish manifest first.
    #[derive(Clone,Copy,Debug,PartialEq,Eq)]
    enum Stage { FileSynced, Linked, DirectorySynced }
    fn publish(dir:&Path,filename:&str,bytes:&[u8],hook:&mut impl FnMut(Stage))->Result<(),Error>{
        let dst=dir.join(filename);
        let (temp,mut file)=loop {
            let temp=dir.join(format!(".tmp-{}-{}",std::process::id(),TEMP.fetch_add(1,Ordering::Relaxed)));
            match OpenOptions::new().create_new(true).write(true).open(&temp){
                Ok(f)=>break(temp,f),
                Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,
                Err(e)=>return Err(e.into())
            }
        };
        let result=(||{
            file.write_all(bytes)?;file.sync_all()?;drop(file);hook(Stage::FileSynced);
            match fs::hard_link(&temp,&dst){
                Ok(())=>{},
                Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>{
                    if bounded_read(&dst,bytes.len())?!=bytes{return Err(Error::Identity);}
                },
                Err(e)=>return Err(e.into()),
            }
            hook(Stage::Linked);
            File::open(dir)?.sync_all()?;
            hook(Stage::DirectorySynced);
            Ok(())
        })();
        let cleanup=fs::remove_file(&temp);
        result?;
        cleanup?;
        Ok(())
    }
    pub struct Repository {chunks:PathBuf,manifests:PathBuf}
    impl Repository {
        /// Native local filesystem; hard-link and directory fsync support required.
        pub fn open(root:&Path)->Result<Self,Error>{
            fs::create_dir_all(root)?;
            let chunks=root.join("chunks");let manifests=root.join("manifests");
            fs::create_dir_all(&chunks)?;fs::create_dir_all(&manifests)?;
            File::open(root)?.sync_all()?;
            if let Some(p)=root.parent().filter(|p|!p.as_os_str().is_empty()){File::open(p)?.sync_all()?;}
            Ok(Self{chunks,manifests})
        }
        pub fn save(&self,store:&AudioStore,id:&ContentId)->Result<(),Error>{
            self.save_observed(store,id,|_,_|{})
        }
        fn save_observed(&self,store:&AudioStore,id:&ContentId,mut hook:impl FnMut(bool,Stage))->Result<(),Error>{
            let m=store.assets.get(id).ok_or(Error::Store(StoreError::Missing))?;
            let manifest=encode(id,m)?;
            // Verify original PCM identity before publishing any new objects.
            store.restore(id).map_err(Error::Store)?;
            for c in &m.chunks {
                let bytes=store.bytes.get(c).ok_or(Error::Store(StoreError::Missing))?;
                if ChunkStore::id(bytes)!=*c{return Err(Error::Identity);}
                publish(&self.chunks,&name(c),bytes,&mut |stage|hook(false,stage))?;
            }
            publish(&self.manifests,&name(id),&manifest,&mut |stage|hook(true,stage))
        }
        pub fn load(&self,store:&mut AudioStore,id:&ContentId)->Result<ContentId,Error>{
            let b=bounded_read(&self.manifests.join(name(id)),HEADER+RECORD*(MAX_FRAMES/CHUNK_FRAMES))?;
            let (declared,m)=decode(&b)?;
            if declared!=*id{return Err(Error::Identity);}
            let mut pcm=Vec::with_capacity(m.frames);
            for (i,c) in m.chunks.iter().enumerate(){
                let bytes=bounded_read(&self.chunks.join(name(c)),MAX_CHUNK)?;
                let frames=(m.frames-i*CHUNK_FRAMES).min(CHUNK_FRAMES);
                if bytes.len()!=frames*8 || ChunkStore::id(&bytes)!=*c{return Err(Error::Identity);}
                for f in bytes.chunks_exact(8){
                    pcm.push([f32::from_le_bytes(f[..4].try_into().unwrap()),f32::from_le_bytes(f[4..].try_into().unwrap())]);
                }
            }
            if audio_id(m.rate,&pcm).map_err(|e|Error::Store(StoreError::Audio(e)))?!=*id{return Err(Error::Identity);}
            store.insert(m.rate,&pcm).map_err(Error::Store)
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        struct Temp(PathBuf);
        impl Temp {
            fn new()->Self{
                let base=std::env::var_os("TURING_TEST_TMP").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
                loop {
                    let p=base.join(format!("turing-daw006-{}-{}",std::process::id(),TEMP.fetch_add(1,Ordering::Relaxed)));
                    match fs::create_dir(&p){Ok(())=>return Self(p),Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,Err(e)=>panic!("{e}")}
                }
            }
        }
        impl Drop for Temp {fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
        fn store()->AudioStore{AudioStore::new(3*MAX_CHUNK,3,4,8)}
        fn fixture()->(Vec<[f32;2]>,Vec<[f32;2]>){
            let a:Vec<[f32;2]>=(0..2*CHUNK_FRAMES).map(|i|[i as f32/16384.,-0.25]).collect();
            let mut b=a.clone();b[CHUNK_FRAMES+7]=[0.75,-0.5];(a,b)
        }
        // Test-only subprocess entry. Normal test runs are inert.
        #[test] fn child_writer(){
            let Some(root)=std::env::var_os("TURING_DAW007_CHILD_ROOT") else{return};
            let point=std::env::var("TURING_DAW007_POINT").unwrap();
            let repo=Repository::open(Path::new(&root)).unwrap();
            let (_,b)=fixture();let mut s=store();let id=s.insert(48000,&b).unwrap();
            repo.save_observed(&s,&id,|manifest,stage|{
                let label=format!("{}:{:?}",if manifest{"manifest"}else{"chunk"},stage);
                if label==point {
                    // Parent observes rendezvous and kills only this fixture child.
                    fs::write(Path::new(&root).join("rendezvous"),label.as_bytes()).unwrap();
                    loop {std::thread::sleep(std::time::Duration::from_secs(1));}
                }
            }).unwrap();
        }
        #[test] fn actual_process_kill_and_recovery(){
            use std::{process::{Command,Stdio},time::{Duration,Instant}};
            for point in ["chunk:FileSynced","chunk:Linked","chunk:DirectorySynced",
                          "manifest:FileSynced","manifest:Linked","manifest:DirectorySynced"] {
                let t=Temp::new();let repo=Repository::open(&t.0).unwrap();
                let (a,b)=fixture();let mut s=store();
                let old=s.insert(48000,&a).unwrap();repo.save(&s,&old).unwrap();
                let new=audio_id(48000,&b).unwrap();
                let mut child=Command::new(std::env::current_exe().unwrap())
                    .args(["--exact","asset_store::durable::native::tests::child_writer","--nocapture"])
                    .env("TURING_DAW007_CHILD_ROOT",&t.0).env("TURING_DAW007_POINT",point)
                    .stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
                let until=Instant::now()+Duration::from_secs(10);
                let marker=t.0.join("rendezvous");
                let reached=loop {
                    if fs::read_to_string(&marker).ok().as_deref()==Some(point){break true;}
                    if child.try_wait().unwrap().is_some() || Instant::now()>=until {break false;}
                    std::thread::sleep(Duration::from_millis(10));
                };
                if !reached {let _=child.kill();let _=child.wait();panic!("failpoint not reached: {point}");}
                child.kill().unwrap();
                let status=child.wait().unwrap();assert!(!status.success());
                drop(repo);drop(s);
                let repo=Repository::open(&t.0).unwrap();let mut recovered=store();
                repo.load(&mut recovered,&old).unwrap();
                assert_eq!(recovered.restore(&old).unwrap().1,a);
                let visible=repo.manifests.join(name(&new)).exists();
                assert_eq!(visible,point=="manifest:Linked" || point=="manifest:DirectorySynced");
                if visible {
                    repo.load(&mut recovered,&new).unwrap();assert_eq!(recovered.restore(&new).unwrap().1,b);
                } else {
                    assert!(repo.load(&mut recovered,&new).is_err());
                    assert_eq!(recovered.asset_count(),1);
                }
                // Retry publishes or reuses valid objects; old state survives.
                assert_eq!(recovered.insert(48000,&b).unwrap(),new);
                repo.save(&recovered,&new).unwrap();
                drop(recovered);let mut fresh=store();repo.load(&mut fresh,&new).unwrap();
                assert_eq!(fresh.restore(&new).unwrap().1,b);
                println!("process-kill recovery PASS: {point}, new_manifest_visible={visible}");
            }
        }
        #[test] fn restart_replay_and_dedup(){
            let t=Temp::new();let repo=Repository::open(&t.0).unwrap();
            let mut s=store();let mut a=vec![[0.25,-0.0];2*CHUNK_FRAMES];a[CHUNK_FRAMES]=[0.5,-0.5];
            let one=s.insert(48000,&a).unwrap();repo.save(&s,&one).unwrap();
            a[CHUNK_FRAMES+1]=[0.75,-0.5];let two=s.insert(48000,&a).unwrap();
            repo.save(&s,&two).unwrap();repo.save(&s,&two).unwrap();
            assert_eq!(fs::read_dir(&repo.chunks).unwrap().count(),3);
            assert_eq!(fs::read_dir(&repo.manifests).unwrap().count(),2);
            drop(s);drop(repo);
            let repo=Repository::open(&t.0).unwrap();let mut s=store();
            repo.load(&mut s,&one).unwrap();repo.load(&mut s,&two).unwrap();
            let (_,got)=s.restore(&two).unwrap();
            assert!(a.iter().zip(got).all(|(a,b)|a.map(f32::to_bits)==b.map(f32::to_bits)));
            let p=crate::daw_plan::Plan{sample_rate:48000,source_frames:a.len() as u64,source:two,entries:vec![]};
            let mut out=vec![[9.;2];a.len()];s.replay(&p,&mut out).unwrap();
            assert_eq!(out,a);
        }
        #[test] fn damaged_chunk_rejected_without_partial_store(){
            let t=Temp::new();let repo=Repository::open(&t.0).unwrap();
            let mut s=store();let a=[[0.25,-0.0];8];let id=s.insert(48000,&a).unwrap();
            repo.save(&s,&id).unwrap();let c=s.assets[&id].chunks[0];let p=repo.chunks.join(name(&c));
            let mut b=fs::read(&p).unwrap();b[0]^=1;fs::write(&p,b).unwrap();
            let mut fresh=store();assert!(matches!(repo.load(&mut fresh,&id),Err(Error::Identity)));
            assert_eq!((fresh.asset_count(),fresh.chunk_count()),(0,0));
            assert!(repo.save(&s,&id).is_err());
            fs::remove_file(p).unwrap();assert!(repo.load(&mut fresh,&id).is_err());assert_eq!(fresh.asset_count(),0);
        }
        #[test] fn conflicting_chunk_does_not_publish_manifest(){
            let t=Temp::new();let repo=Repository::open(&t.0).unwrap();
            let mut s=store();let id=s.insert(48000,&[[0.5,0.25];4]).unwrap();
            let c=s.assets[&id].chunks[0];fs::write(repo.chunks.join(name(&c)),[0;32]).unwrap();
            assert!(repo.save(&s,&id).is_err());assert_eq!(fs::read_dir(&repo.manifests).unwrap().count(),0);
        }
        #[test] fn capacity_refusal_on_load(){
            let t=Temp::new();let repo=Repository::open(&t.0).unwrap();let mut s=store();
            let id=s.insert(48000,&[[0.5,0.25];4]).unwrap();repo.save(&s,&id).unwrap();
            let mut tiny=AudioStore::new(1,1,1,1);assert!(repo.load(&mut tiny,&id).is_err());assert_eq!(tiny.asset_count(),0);
        }
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn canonical_and_all_truncations(){
        let m=Manifest{rate:48000,frames:CHUNK_FRAMES+1,chunks:vec![[1;32],[2;32]]};
        let id=[3;32];let b=encode(&id,&m).unwrap();assert_eq!(b.len(),120);
        let (i,d)=decode(&b).unwrap();assert_eq!(i,id);assert_eq!(encode(&i,&d).unwrap(),b);
        for n in 0..b.len(){assert!(decode(&b[..n]).is_err());}
        let mut x=b.clone();x.push(0);assert!(decode(&x).is_err());
        let mut x=b.clone();x[7]=b'2';assert!(decode(&x).is_err());
        let mut x=b;x[12..16].copy_from_slice(&u32::MAX.to_le_bytes());assert!(decode(&x).is_err());
    }
}
