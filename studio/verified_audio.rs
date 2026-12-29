//! Canonical stereo f32 PCM identity and fail-closed offline replay.
use turing_core::content_id::{ContentHasher, ContentId};
use crate::daw_plan::{self, Asset, Plan};

#[derive(Debug, PartialEq, Eq)]
pub enum Error { Rate, NonFinite, Identity, Plan(daw_plan::Error) }

/// Canonical payload: u32 LE rate, u64 LE frame count, interleaved
/// IEEE-754 f32 LE samples. Signed zero is preserved. NaN/Inf rejected.
/// This identity is distinct from a hash of a WAV container.
pub fn audio_id(rate: u32, pcm: &[[f32;2]]) -> Result<ContentId, Error> {
    if !(8000..=192000).contains(&rate) { return Err(Error::Rate); }
    let mut h = ContentHasher::new(b"turing.audio.stereo.f32le.v1");
    h.update(&rate.to_le_bytes());
    h.update(&(pcm.len() as u64).to_le_bytes());
    // Batch canonical bytes without allocating a whole-track serialization.
    let mut block = [0u8; 4096];
    for frames in pcm.chunks(512) {
        for (frame, bytes) in frames.iter().zip(block.chunks_exact_mut(8)) {
            if !frame[0].is_finite() || !frame[1].is_finite() { return Err(Error::NonFinite); }
            bytes[..4].copy_from_slice(&frame[0].to_bits().to_le_bytes());
            bytes[4..].copy_from_slice(&frame[1].to_bits().to_le_bytes());
        }
        h.update(&block[..frames.len()*8]);
    }
    Ok(h.finish())
}

/// Verify actual source and replacement bytes against supplied IDs,
/// then invoke the bounded transactional plan renderer.
/// No authentication or authorization of a plan author is implied.
pub fn verified_replay(plan: &Plan, source: &Asset<'_>,
                       replacements: &[Asset<'_>], out: &mut [[f32;2]]) -> Result<(),Error> {
    plan.validate().map_err(Error::Plan)?;
    if source.id != plan.source || replacements.len() != plan.entries.len() {
        return Err(Error::Identity);
    }
    if source.rate != plan.sample_rate || replacements.iter().any(|a| a.rate != plan.sample_rate) {
        return Err(Error::Rate);
    }
    if source.pcm.len() as u64 != plan.source_frames || out.len() != source.pcm.len() {
        return Err(Error::Plan(daw_plan::Error::Shape));
    }
    for (entry, asset) in plan.entries.iter().zip(replacements) {
        if entry.asset != asset.id { return Err(Error::Identity); }
        if entry.frames != asset.pcm.len() as u64 { return Err(Error::Plan(daw_plan::Error::Shape)); }
    }
    if audio_id(source.rate, source.pcm)? != source.id { return Err(Error::Identity); }
    for a in replacements {
        if audio_id(a.rate,a.pcm)? != a.id { return Err(Error::Identity); }
    }
    daw_plan::replay(plan,source,replacements,out).map_err(Error::Plan)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::daw_plan::Entry;
    fn asset(rate:u32, pcm:&[[f32;2]]) -> Asset<'_> {
        Asset {id:audio_id(rate,pcm).unwrap(),rate,pcm}
    }
    fn plan(s:&Asset<'_>,r:&Asset<'_>)->Plan {
        Plan {sample_rate:s.rate,source_frames:s.pcm.len() as u64,source:s.id,
            entries:vec![Entry{start:1,frames:r.pcm.len() as u64,fade:0,asset:r.id}]}
    }
    #[test] fn identity_binds_rate_shape_bits_and_order() {
        let x=[[0.0,-0.0],[0.25,-0.5]];
        let id=audio_id(48000,&x).unwrap();
        assert_ne!(id,audio_id(44100,&x).unwrap());
        assert_ne!(id,audio_id(48000,&x[..1]).unwrap());
        assert_ne!(id,audio_id(48000,&[x[1],x[0]]).unwrap());
        assert_ne!(id,audio_id(48000,&[[0.0,0.0],x[1]]).unwrap());
        assert_eq!(audio_id(48000,&[[f32::INFINITY,0.0]]),Err(Error::NonFinite));
    }
    #[test] fn canonical_oracle() {
        let pcm=[[0.0,-0.0],[0.25,-0.5]];
        let id=audio_id(48000,&pcm).unwrap();
        let hex:String=id.iter().map(|x|format!("{x:02x}")).collect();
        assert_eq!(hex,include_str!("audio-id-oracle.txt").trim());
    }
    #[test] fn verified_round_trip_and_tamper_atomic() {
        let s=[[0.25,-0.25];8]; let r=[[1.,-1.];2]; let a=asset(48000,&s); let b=asset(48000,&r);
        let p=Plan::decode(&plan(&a,&b).encode().unwrap()).unwrap();
        let mut out=[[9.;2];8];
        let changed=[[0.5,-0.25];8];
        let bad=Asset{id:a.id,rate:48000,pcm:&changed};
        assert_eq!(verified_replay(&p,&bad,&[asset(48000,&r)],&mut out),Err(Error::Identity));
        assert_eq!(out,[[9.;2];8]);
        let changed_r=[[0.5,-1.];2];
        let bad_r=Asset{id:b.id,rate:48000,pcm:&changed_r};
        assert_eq!(verified_replay(&p,&a,&[bad_r],&mut out),Err(Error::Identity));
        assert_eq!(out,[[9.;2];8]);
        verified_replay(&p,&a,&[b],&mut out).unwrap();
        assert_eq!(out[..1],s[..1]);assert_eq!(out[1..3],r);assert_eq!(out[3..],s[3..]);
    }
    #[test] fn rejects_every_single_sample_bit_change() {
        let s=[[0.25,-0.25];8]; let r=[[1.,-1.];2];let a=asset(48000,&s);let b=asset(48000,&r);let p=plan(&a,&b);
        for i in 0..8 { for ch in 0..2 { for bit in 0..32 {
            let mut x=s;x[i][ch]=f32::from_bits(x[i][ch].to_bits()^(1u32<<bit));
            let bad=Asset{id:a.id,rate:48000,pcm:&x};let mut out=[[9.;2];8];
            assert!(verified_replay(&p,&bad,&[asset(48000,&r)],&mut out).is_err());
            assert_eq!(out,[[9.;2];8]);
        }}}
    }
}
