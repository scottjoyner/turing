mod daw_core;
use daw_core::{render_replace, Region};
use std::{env, fs, io::{BufWriter,Write},error::Error};
fn read_pcm(p:&str)->Result<Vec<[f32;2]>,Box<dyn Error>>{
    let b=fs::read(p)?;if b.len()%4!=0{return Err("unaligned stereo PCM16".into())}
    Ok(b.chunks_exact(4).map(|x|[i16::from_le_bytes([x[0],x[1]]) as f32/32768.0,i16::from_le_bytes([x[2],x[3]]) as f32/32768.0]).collect())
}
fn main()->Result<(),Box<dyn Error>>{
    let a:Vec<String>=env::args().collect();if a.len()!=6{return Err("usage: render_pcm SOURCE REPLACEMENT OUTPUT START_FRAME FADE_FRAMES".into())}
    let src=read_pcm(&a[1])?;let rep=read_pcm(&a[2])?;let start=a[4].parse()?;let fade=a[5].parse()?;let mut out=vec![[0.;2];src.len()];
    render_replace(&src,&rep,Region{start,frames:rep.len(),fade},&mut out).map_err(|e|format!("invalid edit: {e:?}"))?;
    let mut f=BufWriter::new(fs::OpenOptions::new().write(true).create_new(true).open(&a[3])?);for frame in out {for x in frame {f.write_all(&((x*32768.).round().clamp(-32768.,32767.) as i16).to_le_bytes())?;}} f.flush()?;Ok(())
}
