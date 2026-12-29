//! Turing Studio DAW-002: ordered, atomic multi-region edits.
#![forbid(unsafe_code)]
#[path = "daw_core.rs"]
pub mod daw_core;
use daw_core::{render_replace, EditError, Region};

pub struct Edit<'a> {
    pub region: Region,
    pub replacement: &'a [[f32; 2]],
}

#[derive(Debug, PartialEq, Eq)]
pub enum BatchError {
    Edit(EditError),
    OverlapOrUnsorted,
}

/// Preflight the entire immutable edit plan before touching caller-owned output.
/// Sorted, nonoverlapping sample-frame regions; empty plan is an identity.
/// Uses the DAW-001 kernel on edited slices; no intermediate full-track buffers.
/// This is an offline renderer, not a real-time callback.
pub fn render_batch(source: &[[f32; 2]], edits: &[Edit<'_>],
                    out: &mut [[f32; 2]]) -> Result<(), BatchError> {
    use BatchError::Edit as E;
    if source.len() != out.len() { return Err(E(EditError::Shape)); }
    if source.iter().flatten().any(|v| !v.is_finite()) {
        return Err(E(EditError::NonFinite));
    }
    let mut previous_end = 0;
    for edit in edits {
        let r = edit.region;
        if edit.replacement.len() != r.frames { return Err(E(EditError::Shape)); }
        let end = r.start.checked_add(r.frames).ok_or(E(EditError::Bounds))?;
        if r.frames == 0 || end > source.len() { return Err(E(EditError::Bounds)); }
        if r.start < previous_end { return Err(BatchError::OverlapOrUnsorted); }
        if r.fade > r.frames / 2 { return Err(E(EditError::Fade)); }
        if edit.replacement.iter().flatten().any(|v| !v.is_finite()) {
            return Err(E(EditError::NonFinite));
        }
        previous_end = end;
    }
    out.copy_from_slice(source);
    for edit in edits {
        let r = edit.region;
        let range = r.start..r.start+r.frames;
        // All fallible preconditions of DAW-001 were checked above.
        render_replace(&source[range.clone()], edit.replacement,
            Region { start: 0, ..r }, &mut out[range]).map_err(E)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn edit(start:usize, replacement:&[[f32;2]], fade:usize)->Edit<'_> {
        Edit{region:Region{start,frames:replacement.len(),fade},replacement}
    }
    #[test] fn independent_regions_match_single_kernel() {
        let s=[[0.25,-0.25];24]; let a=[[0.8,-0.8];6];let b=[[-0.5,0.5];4];
        let mut o=[[0.;2];24];let mut expected=o;let mut temp=o;
        render_replace(&s,&a,Region{start:2,frames:6,fade:2},&mut temp).unwrap();
        render_replace(&temp,&b,Region{start:15,frames:4,fade:1},&mut expected).unwrap();
        render_batch(&s,&[edit(2,&a,2),edit(15,&b,1)],&mut o).unwrap();
        assert_eq!(o.map(|f|f.map(f32::to_bits)),expected.map(|f|f.map(f32::to_bits)));
    }
    #[test] fn invalid_late_edit_preserves_entire_output() {
        let s=[[0.;2];10];let a=[[1.;2];3];let b=[[f32::NAN;2];2];let mut o=[[7.;2];10];
        assert_eq!(render_batch(&s,&[edit(0,&a,0),edit(8,&b,0)],&mut o),
            Err(BatchError::Edit(EditError::NonFinite)));assert_eq!(o,[[7.;2];10]);
    }
    #[test] fn overlap_and_unsorted_rejected() {
        let s=[[0.;2];10];let a=[[1.;2];3];let mut o=[[7.;2];10];
        for (x,y) in [(2,4),(7,0)] {
            assert_eq!(render_batch(&s,&[edit(x,&a,0),edit(y,&a,0)],&mut o),
                Err(BatchError::OverlapOrUnsorted));assert_eq!(o,[[7.;2];10]);
        }
    }
    #[test] fn bounds_overflow_rejected() {
        let s=[[0.;2];10];let a=[[1.;2];3];let mut o=[[7.;2];10];
        assert_eq!(render_batch(&s,&[edit(usize::MAX,&a,0)],&mut o),
            Err(BatchError::Edit(EditError::Bounds)));assert_eq!(o,[[7.;2];10]);
    }
    #[test] fn adjacent_regions_allowed() {
        let s=[[0.;2];6];let a=[[1.;2];2];let b=[[2.;2];2];let mut o=s;
        render_batch(&s,&[edit(1,&a,0),edit(3,&b,0)],&mut o).unwrap();
        assert_eq!(o,[[0.;2],[1.;2],[1.;2],[2.;2],[2.;2],[0.;2]]);
    }
    #[test] fn identity_preserves_signed_zero() {
        let s=[[-0.0,0.0],[1.,-1.]];let mut o=[[9.;2];2];
        render_batch(&s,&[],&mut o).unwrap();
        assert_eq!(o.map(|f|f.map(f32::to_bits)),s.map(|f|f.map(f32::to_bits)));
    }
    #[test] fn invalid_fade_and_shape_preserve_output() {
        let s=[[0.;2];6];let a=[[1.;2];2];let mut o=[[9.;2];6];
        assert_eq!(render_batch(&s,&[edit(1,&a,2)],&mut o),Err(BatchError::Edit(EditError::Fade)));
        assert_eq!(render_batch(&s,&[Edit{region:Region{start:1,frames:3,fade:0},replacement:&a}],&mut o),
            Err(BatchError::Edit(EditError::Shape)));assert_eq!(o,[[9.;2];6]);
    }
    #[test] fn exhaustive_small_nonoverlapping_plans() {
        let s=[[0.25,-0.25];16];let a=[[1.,-1.];16];let b=[[-0.5,0.5];16];
        let mut count=0;
        for x in 0..16 { for xe in x+1..=16 { for y in xe..16 { for ye in y+1..=16 {
            let mut o=[[0.;2];16];let mut expected=s;
            expected[x..xe].copy_from_slice(&a[..xe-x]);expected[y..ye].copy_from_slice(&b[..ye-y]);
            render_batch(&s,&[edit(x,&a[..xe-x],0),edit(y,&b[..ye-y],0)],&mut o).unwrap();
            assert_eq!(o,expected);count+=1;
        }}}}
        assert_eq!(count,3060);
    }
}
