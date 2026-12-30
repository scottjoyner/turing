//! Shadow arithmetic comparator, not the verified project renderer.
use std::cell::RefCell;
const N:usize=8192;
struct Buffers{source:[f32;N],replacement:[f32;N],out:[f32;N]}
thread_local!{static B:RefCell<Box<Buffers>>=RefCell::new(Box::new(Buffers{source:[0.;N],replacement:[0.;N],out:[0.;N]}));}
#[cfg(target_arch="wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn blend_ptr(which:u32)->u32{
 B.with(|b|{let mut b=b.borrow_mut();match which{0=>b.source.as_mut_ptr() as u32,1=>b.replacement.as_mut_ptr() as u32,2=>b.out.as_mut_ptr() as u32,_=>0}})
}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn blend(start:i32,total:i32,fade:i32,n:i32)->i32{
 if start<0||total<=0||total>16777216||fade<0||fade>total/2{return -1;}
 if n<=0||n>N as i32||n%2!=0{return -2;}
 let frames=n/2;if start>total||frames>total-start{return -3;}
 B.with(|b|{
  let mut b=b.borrow_mut();
  for i in 0..frames as usize{
   let j=start+i as i32;let edge=j.min(total-1-j);
   let w=if fade==0||edge>=fade{1.0}else{edge as f64/fade as f64};
   for ch in 0..2{let k=i*2+ch;b.out[k]=(b.source[k] as f64*(1.-w)+b.replacement[k] as f64*w) as f32;}
  }
 });frames
}
fn main(){}
