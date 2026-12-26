// Q24: independent Rust implementation of the fixed TQP1 computation ABI.
#![cfg_attr(target_arch = "wasm32", no_std)]

const INPUT_CAP: usize = 538;
const NODE_CAP: usize = 128;

fn compute(frame: &[u8], out: &mut [u8; NODE_CAP]) -> Result<usize, i32> {
    out.fill(255);
    if frame.len() < 10 || frame.len() > INPUT_CAP || &frame[..4] != b"TQP1" || frame[7] != 0 {
        return Err(-1);
    }
    let (n, roots, hops) = (frame[4] as usize, frame[5] as usize, frame[6]);
    let edges = u16::from_le_bytes([frame[8], frame[9]]) as usize;
    if n == 0
        || n > NODE_CAP
        || roots == 0
        || roots > 16
        || roots > n
        || hops > 8
        || edges > 256
        || frame.len() != 10 + 2 * edges + roots
    {
        return Err(-2);
    }
    let mut prev = None;
    for e in frame[10..10 + 2 * edges].chunks_exact(2) {
        let (a, b) = (e[0] as usize, e[1] as usize);
        let key = a * NODE_CAP + b;
        if a >= n || b >= n || prev.is_some_and(|p| key <= p) {
            return Err(-3);
        }
        prev = Some(key);
    }
    let mut queue = [0usize; NODE_CAP];
    let mut tail = 0;
    let mut last = None;
    for &r in &frame[10 + 2 * edges..] {
        let r = r as usize;
        if r >= n || last.is_some_and(|p| r <= p) {
            return Err(-4);
        }
        queue[tail] = r;
        tail += 1;
        last = Some(r);
    }
    for &r in &queue[..tail] {
        out[r] = 0;
    }
    let mut head = 0;
    while head < tail {
        let a = queue[head];
        head += 1;
        let d = out[a];
        if d == hops {
            continue;
        }
        for e in frame[10..10 + 2 * edges].chunks_exact(2) {
            if e[0] as usize != a {
                continue;
            }
            let b = e[1] as usize;
            if out[b] == 255 {
                out[b] = d + 1;
                queue[tail] = b;
                tail += 1;
            }
        }
    }
    Ok(n)
}
// Wasm exports are synchronous and single-instance; host owns buffer access.
#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::{INPUT_CAP, NODE_CAP, compute};
    static mut INPUT: [u8; INPUT_CAP] = [0; INPUT_CAP];
    static mut OUTPUT: [u8; NODE_CAP] = [255; NODE_CAP];
    #[unsafe(no_mangle)]
    pub extern "C" fn input_ptr() -> *mut u8 {
        &raw mut INPUT as *mut u8
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn output_ptr() -> *mut u8 {
        &raw mut OUTPUT as *mut u8
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn input_cap() -> u32 {
        INPUT_CAP as u32
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn reach(len: u32) -> i32 {
        // SAFETY: distinct fixed arrays; this export runs synchronously.
        // Validate length before constructing a slice; no shared memory.
        unsafe {
            let out = &mut *(&raw mut OUTPUT);
            if len as usize > INPUT_CAP {
                out.fill(255);
                return -1;
            }
            let input = core::slice::from_raw_parts(input_ptr(), len as usize);
            match compute(input, out) {
                Ok(n) => n as i32,
                Err(e) => e,
            }
        }
    }
    #[panic_handler]
    fn panic(_: &core::panic::PanicInfo) -> ! {
        core::arch::wasm32::unreachable()
    }
}
#[cfg(not(target_arch = "wasm32"))]
fn main() {
    use std::io::{Read, Write};
    let mut input = [0u8; INPUT_CAP + 1];
    let mut n = 0;
    let mut stdin = std::io::stdin().lock();
    while n < input.len() {
        match stdin.read(&mut input[n..]) {
            Ok(0) => break,
            Ok(k) => n += k,
            Err(_) => std::process::exit(2),
        }
    }
    let mut out = [255; NODE_CAP];
    match compute(&input[..n], &mut out) {
        Ok(n) => {
            if std::io::stdout().lock().write_all(&out[..n]).is_err() {
                std::process::exit(3);
            }
        }
        Err(_) => std::process::exit(2),
    }
}
