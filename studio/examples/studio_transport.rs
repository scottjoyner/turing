//! Scalar, bounds-checked WASM ABI; no caller-provided raw pointers.
//! JS may view the fixed output allocation after a successful render. Views
//! must be reacquired after any call that may grow linear memory.
use turing_studio::transport::Transport;
thread_local!{static T:std::cell::RefCell<Transport>=std::cell::RefCell::new(Transport::new());}
fn ok(r:Result<(),turing_studio::transport::Error>)->u32{u32::from(r.is_ok())}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_begin()->u32{T.with(|t|t.borrow_mut().begin());1}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_abort()->u32{T.with(|t|t.borrow_mut().abort());1}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_asset_begin(rate:u32,n:u32)->u32{T.with(|t|ok(t.borrow_mut().asset_begin(rate,n as usize)))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_asset_frame(l:u32,r:u32)->u32{T.with(|t|ok(t.borrow_mut().asset_frame(l,r)))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_asset_commit()->u32{T.with(|t|u32::from(t.borrow_mut().asset_commit().is_ok()))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_asset_word(i:u32)->u32{T.with(|t|{
    let t=t.borrow();let Some(id)=t.last_id()else{return 0};
    if i>=8{return 0;}let p=i as usize*4;u32::from_le_bytes(id[p..p+4].try_into().unwrap())
})}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_plan_begin(n:u32)->u32{T.with(|t|ok(t.borrow_mut().plan_begin(n as usize)))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_plan_byte(b:u32)->u32{T.with(|t|ok(t.borrow_mut().plan_byte(b)))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_publish()->u32{T.with(|t|t.borrow_mut().publish().unwrap_or(0))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_frames(g:u32)->u32{T.with(|t|t.borrow().frames(g).map(|x|x as u32).unwrap_or(0))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_rate(g:u32)->u32{T.with(|t|t.borrow().sample_rate(g).unwrap_or(0))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_close(g:u32)->u32{T.with(|t|ok(t.borrow_mut().close(g)))}
#[cfg_attr(target_arch="wasm32",unsafe(no_mangle))]
pub extern "C" fn studio_render(g:u32,start:u32,len:u32)->u32{T.with(|t|ok(t.borrow_mut().render(g,start as usize,len as usize)))}
#[cfg(target_arch="wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn studio_output_ptr(g:u32)->u32{T.with(|t|t.borrow().output(g).map(|b|b.as_ptr() as u32).unwrap_or(0))}
// Trusted same-instance host writes only into this fixed staging allocation.
#[cfg(target_arch="wasm32")]
thread_local!{static STAGING:std::cell::RefCell<Box<[[f32;2];4096]>>=std::cell::RefCell::new(Box::new([[0.;2];4096]));}
#[cfg(target_arch="wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn studio_upload_ptr()->u32{STAGING.with(|s|s.borrow_mut().as_mut_ptr() as u32)}
#[cfg(target_arch="wasm32")]
#[unsafe(no_mangle)]
pub extern "C" fn studio_upload_frames(n:u32)->u32{
    if n==0 || n>4096{return 0;}
    STAGING.with(|s|T.with(|t|ok(t.borrow_mut().asset_frames(&s.borrow()[..n as usize]))))
}
fn main(){}
