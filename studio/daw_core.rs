//! Turing Studio DAW-001: deterministic stereo edit rendering.
#![forbid(unsafe_code)]

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Region {
    pub start: usize,
    pub frames: usize,
    pub fade: usize,
}

#[derive(Debug, PartialEq, Eq)]
pub enum EditError {
    Shape, Bounds, Fade, NonFinite,
}

/// Render one nondestructive replacement into caller-owned output.
/// All offsets are sample frames, not scalar samples. Fade regions lie
/// within the edit. Outside the edit, source values are copied bit-for-bit.
/// No allocation; validation occurs before output mutation.
/// This is an offline kernel, not yet a real-time callback.
pub fn render_replace(
    source: &[[f32; 2]],
    replacement: &[[f32; 2]],
    region: Region,
    out: &mut [[f32; 2]],
) -> Result<(), EditError> {
    if out.len() != source.len() || replacement.len() != region.frames {
        return Err(EditError::Shape);
    }
    let end = region.start.checked_add(region.frames).ok_or(EditError::Bounds)?;
    if region.frames == 0 || end > source.len() {
        return Err(EditError::Bounds);
    }
    if region.fade > region.frames / 2 {
        return Err(EditError::Fade);
    }
    if source.iter().chain(replacement).flatten().any(|x| !x.is_finite()) {
        return Err(EditError::NonFinite);
    }
    out.copy_from_slice(source);
    for (i, r) in replacement.iter().enumerate() {
        let w = if region.fade == 0 { 1.0 } else {
            let edge = i.min(region.frames - 1 - i);
            (edge as f64 / region.fade as f64).min(1.0)
        };
        let a = source[region.start + i];
        out[region.start + i] = [
            (a[0] as f64 * (1.0 - w) + r[0] as f64 * w) as f32,
            (a[1] as f64 * (1.0 - w) + r[1] as f64 * w) as f32,
        ];
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn exact_outside() {
        let s = [[0.25, -0.5]; 12]; let r = [[0.75, 0.5]; 6];
        let mut o = [[0.; 2]; 12];
        render_replace(&s, &r, Region{start:3,frames:6,fade:2}, &mut o).unwrap();
        assert_eq!(o[..3], s[..3]); assert_eq!(o[9..], s[9..]);
        assert_eq!(o[3], s[3]); assert_eq!(o[4], [0.5,0.0]);
        assert_eq!(o[5], r[2]); assert_eq!(o[8],s[8]);
    }
    #[test] fn zero_fade() {
        let s = [[0.;2];4];let r = [[1.;2];2];let mut o=s;
        render_replace(&s,&r,Region{start:1,frames:2,fade:0},&mut o).unwrap();
        assert_eq!(o,[[0.;2],[1.;2],[1.;2],[0.;2]]);
    }
    #[test] fn invalid_bounds_transactional() {
        let s = [[0.;2];4];let r = [[1.;2];2];let mut o=[[3.;2];4];
        assert_eq!(render_replace(&s,&r,Region{start:usize::MAX,frames:2,fade:0},&mut o),Err(EditError::Bounds));assert_eq!(o,[[3.;2];4]);
    }
    #[test] fn invalid_fade_transactional() {
        let s = [[0.;2];4];let r = [[1.;2];2];let mut o=[[3.;2];4];
        assert_eq!(render_replace(&s,&r,Region{start:1,frames:2,fade:2},&mut o),Err(EditError::Fade));assert_eq!(o,[[3.;2];4]);
    }
    #[test] fn invalid_shape_transactional() {
        let s = [[0.;2];4];let r = [[1.;2];2];let mut o=[[3.;2];4];
        assert_eq!(render_replace(&s,&r,Region{start:1,frames:3,fade:0},&mut o),Err(EditError::Shape));assert_eq!(o,[[3.;2];4]);
    }
    #[test] fn rejects_nonfinite() {
        let s = [[0.;2];4];let r = [[f32::NAN;2];2];let mut o=[[3.;2];4];
        assert_eq!(render_replace(&s,&r,Region{start:1,frames:2,fade:0},&mut o),Err(EditError::NonFinite));assert_eq!(o,[[3.;2];4]);
    }
    #[test] fn deterministic() {
        let s = [[-0.5,0.25];8];let r = [[1.,-1.];6];let mut a=s;let mut b=s;let reg=Region{start:1,frames:6,fade:2};
        render_replace(&s,&r,reg,&mut a).unwrap();render_replace(&s,&r,reg,&mut b).unwrap();
        assert_eq!(a.map(|v|v.map(f32::to_bits)),b.map(|v|v.map(f32::to_bits)));
    }
}
