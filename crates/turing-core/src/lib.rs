//! Stable, dependency-free domain primitives for Turing.
#![forbid(unsafe_code)]

#[cfg(feature = "content-id")]
pub mod content_id;
#[cfg(feature = "content-id")]
pub mod chunk_store;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WorldPosition {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}
impl WorldPosition {
    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite() && self.z.is_finite()
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Confidence(f32);
impl Confidence {
    pub fn new(value: f32) -> Result<Self, &'static str> {
        if value.is_finite() && (0.0..=1.0).contains(&value) {
            Ok(Self(value))
        } else {
            Err("confidence must be finite and within [0, 1]")
        }
    }
    pub fn value(self) -> f32 {
        self.0
    }
}

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub struct TileKey {
    pub level: u8,
    pub x: i32,
    pub z: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct WorldManifest {
    pub schema_version: u16,
    pub world_id: String,
    pub tile_size_metres: f64,
}
impl WorldManifest {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.schema_version != 1 {
            return Err("unsupported world schema version");
        }
        if self.world_id.trim().is_empty() {
            return Err("world_id must not be empty");
        }
        if !self.tile_size_metres.is_finite() || self.tile_size_metres <= 0.0 {
            return Err("tile size must be finite and positive");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_manifest() {
        let m = WorldManifest {
            schema_version: 1,
            world_id: "poc-world".into(),
            tile_size_metres: 64.0,
        };
        assert_eq!(m.validate(), Ok(()));
    }

    #[test]
    fn rejects_invalid_values() {
        assert!(Confidence::new(1.1).is_err());
        assert!(Confidence::new(f32::NAN).is_err());
        let m = WorldManifest {
            schema_version: 1,
            world_id: "world".into(),
            tile_size_metres: 0.0,
        };
        assert!(m.validate().is_err());
    }
}
