//! Identical native and WASM fixtures using the actual Studio renderer.
//! Qualification entrypoints only; not a production audio transport ABI.
use turing_studio::{asset_store::AudioStore,daw_plan::{Entry,Plan}};
use turing_core::content_id::ContentHasher;
const SIZES:[usize;8]=[1,7,127,128,257,1024,4095,4096];
const N:usize=3*4096+19;

fn fixture()->Vec<[u8;32]>{
    let source:Vec<_>=(0..N).map(|i|[i as f32/N as f32,-0.0]).collect();
    let a=vec![[0.75,-0.25];4105];
    let b=vec![[f32::MAX,-0.0];17];
    let mut store=AudioStore::new(8*32768,8,4,16);
    let src=store.insert(48000,&source).unwrap();
    let c=store.insert(48000,&a).unwrap();
    let d=store.insert(48000,&b).unwrap();
    let p=Plan{sample_rate:48000,source_frames:N as u64,source:src,entries:vec![
        Entry{start:4093,frames:a.len() as u64,fade:2048,asset:c},
        Entry{start:9000,frames:17,fade:0,asset:d}]};
    let encoded=p.encode().unwrap();
    let p=Plan::decode(&encoded).unwrap();
    let mut oracle=vec![[0.;2];N];store.replay(&p,&mut oracle).unwrap();
    let prepared=store.prepare_blocks(&p).unwrap();
    let mut results=vec![src,c,d];
    for size in SIZES{
        let mut h=ContentHasher::new(b"turing.studio.parity.v1");
        h.update(&encoded);
        h.update(&(size as u64).to_le_bytes());
        let mut out=vec![[0.;2];size];
        for start in (0..N).step_by(size){
            let end=(start+size).min(N);
            let window=&mut out[..end-start];
            prepared.render(start,window).unwrap();
            for (x,y) in window.iter().zip(&oracle[start..end]){
                assert_eq!(x.map(f32::to_bits),y.map(f32::to_bits));
                for v in x{h.update(&v.to_bits().to_le_bytes());}
            }
        }
        results.push(h.finish());
    }
    results
}

#[cfg(target_arch="wasm32")]
thread_local! {
    static RESULTS:std::cell::RefCell<Vec<[u8;32]>>=const {std::cell::RefCell::new(Vec::new())};
}
#[cfg(target_arch="wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn parity_run()->u32{
    let r=fixture();let n=r.len() as u32;
    RESULTS.with(|s|*s.borrow_mut()=r);n
}
#[cfg(target_arch="wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn parity_word(index:u32,word:u32)->u32{
    RESULTS.with(|s|{
        let s=s.borrow();
        if word>=8 || index as usize>=s.len(){return 0;}
        let p=word as usize*4;
        u32::from_le_bytes(s[index as usize][p..p+4].try_into().unwrap())
    })
}

fn main(){
    #[cfg(not(target_arch="wasm32"))]
    for (i,d) in fixture().iter().enumerate(){
        println!("{} {}",i,d.iter().map(|x|format!("{x:02x}")).collect::<String>());
    }
}
