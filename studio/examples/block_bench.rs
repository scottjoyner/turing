//! Bounded native benchmark; not an AudioWorklet or real-time qualification.
//! Allocation instrumentation is confined to this standalone executable.
use std::{alloc::{GlobalAlloc,Layout,System},sync::atomic::{AtomicBool,AtomicUsize,Ordering},time::Instant,hint::black_box};
use turing_studio::{asset_store::{AudioStore,block_render::Prepared},daw_plan::{Entry,Plan}};

struct Counter;
static COUNTING:AtomicBool=AtomicBool::new(false);
static ALLOCS:AtomicUsize=AtomicUsize::new(0);
static FREES:AtomicUsize=AtomicUsize::new(0);
unsafe impl GlobalAlloc for Counter {
    unsafe fn alloc(&self,l:Layout)->*mut u8 {
        if COUNTING.load(Ordering::Relaxed){ALLOCS.fetch_add(1,Ordering::Relaxed);}
        unsafe{System.alloc(l)}
    }
    unsafe fn alloc_zeroed(&self,l:Layout)->*mut u8 {
        if COUNTING.load(Ordering::Relaxed){ALLOCS.fetch_add(1,Ordering::Relaxed);}
        unsafe{System.alloc_zeroed(l)}
    }
    unsafe fn realloc(&self,p:*mut u8,l:Layout,n:usize)->*mut u8 {
        if COUNTING.load(Ordering::Relaxed){ALLOCS.fetch_add(1,Ordering::Relaxed);}
        unsafe{System.realloc(p,l,n)}
    }
    unsafe fn dealloc(&self,p:*mut u8,l:Layout) {
        if COUNTING.load(Ordering::Relaxed){FREES.fetch_add(1,Ordering::Relaxed);}
        unsafe{System.dealloc(p,l)}
    }
}
#[global_allocator]
static A:Counter=Counter;
const RATE:u32=48000;
const N:usize=RATE as usize*240;
const CALLS:usize=20000;
fn measure(label:&str,p:&Prepared<'_>,oracle:&[[f32;2]],size:usize){
    let mut out=vec![[0.;2];size];
    let mut times=Vec::with_capacity(CALLS);
    let mut state=0x74ca_5e11_19c3_ae05u64;
    let mut compared=0usize;
    let mut misses=0usize;
    let deadline=size as f64/ RATE as f64 * 1e9;
    // Warm up a representative window before the measured loop.
    p.render(0,&mut out).unwrap();
    let total_start=Instant::now();
    ALLOCS.store(0,Ordering::Relaxed);FREES.store(0,Ordering::Relaxed);
    for i in 0..CALLS {
        state=state.wrapping_mul(6364136223846793005).wrapping_add(1);
        let start=if i%2==0{(i/2*size)%(p.frames()-size+1)}else{(state>>32) as usize%(p.frames()-size+1)};
        COUNTING.store(true,Ordering::Relaxed);
        let t=Instant::now();
        p.render(black_box(start),black_box(&mut out)).unwrap();
        let ns=t.elapsed().as_nanos() as u64;
        COUNTING.store(false,Ordering::Relaxed);
        times.push(ns);
        if ns as f64>deadline{misses+=1;}
        // Outside timed/allocator-counted interval, compare every sample.
        assert!(out.iter().zip(&oracle[start..start+size]).all(|(x,y)|x.map(f32::to_bits)==y.map(f32::to_bits)));
        compared+=size;
    }
    let wall=total_start.elapsed().as_millis();
    times.sort_unstable();
    let alloc=ALLOCS.load(Ordering::Relaxed);let free=FREES.load(Ordering::Relaxed);
    println!("BENCH label={label} block={size} calls={CALLS} compared_frames={compared} p50_ns={} p99_ns={} max_ns={} deadline_ns={:.0} deadline_misses={misses} alloc_calls={alloc} free_calls={free} wall_ms={wall}",times[CALLS/2],times[CALLS*99/100-1],times[CALLS-1],deadline);
    assert_eq!((alloc,free),(0,0));
}
fn main(){
    // Positive allocator instrumentation control, before measurements.
    COUNTING.store(true,Ordering::Relaxed);
    let v=black_box(vec![7u8;1024]);drop(v);
    COUNTING.store(false,Ordering::Relaxed);
    assert!(ALLOCS.load(Ordering::Relaxed)>0 && FREES.load(Ordering::Relaxed)>0);
    println!("ALLOCATOR_CONTROL PASS");
    let mut s=AudioStore::new(128*1024*1024,4096,8,8192);
    let source:Vec<_>=(0..N).map(|i|[i as f32/N as f32, -0.25]).collect();
    let clip:Vec<_>=(0..8192).map(|i|[0.75, i as f32/8192.0-0.5]).collect();
    let src=s.insert(RATE,&source).unwrap();drop(source);
    let repl=s.insert(RATE,&clip).unwrap();
    let p=Plan{sample_rate:RATE,source_frames:N as u64,source:src,entries:(0..64).map(|i|Entry{start:4000+i*170000,frames:8192,fade:960,asset:repl}).collect()};
    let mut oracle=vec![[0.;2];N];let t=Instant::now();s.replay(&p,&mut oracle).unwrap();
    println!("FIXTURE sparse frames={N} edits=64 resident_chunk_bytes={} full_replay_ms={:.3}",s.stored_bytes(),t.elapsed().as_secs_f64()*1000.);
    let t=Instant::now();let prepared=s.prepare_blocks(&p).unwrap();
    println!("PREP label=sparse ms={:.3}",t.elapsed().as_secs_f64()*1000.);
    for size in [128,512,4096]{measure("sparse",&prepared,&oracle,size);}
    drop(oracle);
    // Dense fixture: 4096 one-frame edits at every other frame.
    // Separate store avoids modifying a borrowed store.
    let mut dense=AudioStore::new(1024*1024,32,4,64);
    let a:Vec<_>=(0..8192).map(|i|[i as f32/8192.,-0.0]).collect();
    let src=dense.insert(RATE,&a).unwrap();let clip=dense.insert(RATE,&[[0.75,-0.5]]).unwrap();
    let p=Plan{sample_rate:RATE,source_frames:8192,source:src,entries:(0..4096).map(|i|Entry{start:i*2,frames:1,fade:0,asset:clip}).collect()};
    let mut oracle=vec![[0.;2];8192];dense.replay(&p,&mut oracle).unwrap();
    let t=Instant::now();let prepared=dense.prepare_blocks(&p).unwrap();
    println!("PREP label=dense ms={:.3}",t.elapsed().as_secs_f64()*1000.);
    for size in [128,512,4096]{measure("dense",&prepared,&oracle,size);}
}
