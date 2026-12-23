//! Stable, dependency-light domain primitives for Turing.
#![forbid(unsafe_code)]

pub mod bias_overlay;
pub mod contract_registry;
pub mod graph;
pub mod graph_sim;
#[cfg(target_arch = "wasm32")]
pub mod wasm;

use serde::de::{self, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer};
use serde_json::{Map, Number, Value};
use std::collections::HashSet;
use std::fmt;

const SAFE_INTEGER_MAX: i64 = 9_007_199_254_740_991;
const MAX_WORLD_TILES: usize = 4096;
const MAX_WORLD_EVENTS: usize = 100_000;
const MAX_WORLD_PACKAGE_BYTES: usize = 1024 * 1024;
const MAX_WORLD_EVENT_BYTES: usize = 4 * 1024 * 1024;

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

#[derive(Debug)]
struct StrictValue(Value);

struct StrictValueVisitor;

impl<'de> Deserialize<'de> for StrictValue {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        deserializer.deserialize_any(StrictValueVisitor)
    }
}

impl<'de> Visitor<'de> for StrictValueVisitor {
    type Value = StrictValue;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a JSON value with no duplicate object keys")
    }

    fn visit_bool<E>(self, value: bool) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::Bool(value)))
    }

    fn visit_i64<E>(self, value: i64) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::Number(Number::from(value))))
    }

    fn visit_u64<E>(self, value: u64) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::Number(Number::from(value))))
    }

    fn visit_f64<E>(self, value: f64) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Number::from_f64(value)
            .map(|number| StrictValue(Value::Number(number)))
            .ok_or_else(|| E::custom("non-finite JSON number"))
    }

    fn visit_str<E>(self, value: &str) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::String(value.to_owned())))
    }

    fn visit_string<E>(self, value: String) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::String(value)))
    }

    fn visit_unit<E>(self) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::Null))
    }

    fn visit_none<E>(self) -> Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(StrictValue(Value::Null))
    }

    fn visit_some<D>(self, deserializer: D) -> Result<Self::Value, D::Error>
    where
        D: Deserializer<'de>,
    {
        StrictValue::deserialize(deserializer)
    }

    fn visit_seq<A>(self, mut sequence: A) -> Result<Self::Value, A::Error>
    where
        A: SeqAccess<'de>,
    {
        let mut values = Vec::new();
        while let Some(value) = sequence.next_element::<StrictValue>()? {
            values.push(value.0);
        }
        Ok(StrictValue(Value::Array(values)))
    }

    fn visit_map<A>(self, mut object: A) -> Result<Self::Value, A::Error>
    where
        A: MapAccess<'de>,
    {
        let mut values = Map::new();
        while let Some(key) = object.next_key::<String>()? {
            if values.contains_key(&key) {
                return Err(de::Error::custom(format!(
                    "duplicate JSON object key: {key}"
                )));
            }
            let value = object.next_value::<StrictValue>()?;
            values.insert(key, value.0);
        }
        Ok(StrictValue(Value::Object(values)))
    }
}

fn parse_strict_json(text: &str) -> Result<Value, String> {
    let mut deserializer = serde_json::Deserializer::from_str(text);
    let value = StrictValue::deserialize(&mut deserializer).map_err(|error| error.to_string())?;
    deserializer.end().map_err(|error| error.to_string())?;
    Ok(value.0)
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct WorldBoundsV1 {
    pub min_x: i64,
    pub min_z: i64,
    pub max_x: i64,
    pub max_z: i64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct WorldTileV1 {
    pub level: u8,
    pub x: i64,
    pub z: i64,
    pub asset_path: String,
    pub content_sha256: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct WorldPackageV1 {
    pub schema: String,
    pub world_id: String,
    pub coordinate_frame: String,
    pub tile_size_meters: f64,
    pub bounds: WorldBoundsV1,
    pub tiles: Vec<WorldTileV1>,
}

impl WorldPackageV1 {
    pub fn from_json(text: &str) -> Result<Self, String> {
        if text.is_empty() || text.len() > MAX_WORLD_PACKAGE_BYTES {
            return Err("WorldPackage JSON is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let package: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        package.validate()?;
        Ok(package)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema != "turing.world-package.v1"
            || !valid_world_id(&self.world_id)
            || self.coordinate_frame != "right-handed-y-up-meters"
            || !self.tile_size_meters.is_finite()
            || self.tile_size_meters <= 0.0
            || self.tile_size_meters > 4096.0
        {
            return Err("WorldPackage header is invalid".into());
        }
        let b = &self.bounds;
        if !safe_integer(b.min_x)
            || !safe_integer(b.min_z)
            || !safe_integer(b.max_x)
            || !safe_integer(b.max_z)
            || b.min_x >= b.max_x
            || b.min_z >= b.max_z
        {
            return Err("WorldPackage bounds are invalid".into());
        }
        if self.tiles.len() > MAX_WORLD_TILES {
            return Err("WorldPackage tile list exceeds its bound".into());
        }
        let mut seen = HashSet::new();
        for tile in &self.tiles {
            if tile.level != 0
                || !safe_integer(tile.x)
                || !safe_integer(tile.z)
                || !valid_sha256(&tile.content_sha256)
                || tile.asset_path != format!("assets/tiles/{}.json", tile.content_sha256)
            {
                return Err("WorldPackage tile entry is invalid".into());
            }
            if tile.x < b.min_x || tile.x >= b.max_x || tile.z < b.min_z || tile.z >= b.max_z {
                return Err("WorldPackage tile lies outside declared bounds".into());
            }
            if !seen.insert((tile.level, tile.x, tile.z)) {
                return Err("WorldPackage contains duplicate tile keys".into());
            }
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct WorldEventLogV1 {
    pub schema: String,
    pub world_id: String,
    pub events: Vec<Value>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct WorldReplayResult {
    pub event_count: usize,
    pub camera_tile_x: i64,
    pub camera_tile_z: i64,
}

impl WorldEventLogV1 {
    pub fn replay_json(text: &str, world: &WorldPackageV1) -> Result<WorldReplayResult, String> {
        if text.is_empty() || text.len() > MAX_WORLD_EVENT_BYTES {
            return Err("World event log JSON is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let log: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        log.replay(world)
    }

    pub fn replay(&self, world: &WorldPackageV1) -> Result<WorldReplayResult, String> {
        world.validate()?;
        if self.schema != "turing.world-event-log.v1"
            || self.world_id != world.world_id
            || self.events.len() > MAX_WORLD_EVENTS
        {
            return Err("World event log header is invalid or references another world".into());
        }
        let mut x = 0_i64;
        let mut z = 0_i64;
        validate_camera_bounds(x, z, &world.bounds)?;
        for (index, event) in self.events.iter().enumerate() {
            let object = event
                .as_object()
                .ok_or_else(|| "world event must be an object".to_string())?;
            let sequence = object
                .get("seq")
                .and_then(Value::as_u64)
                .ok_or_else(|| "world event sequence is invalid".to_string())?;
            if sequence != index as u64 {
                return Err("World event sequence must be contiguous from zero".into());
            }
            match object.get("type").and_then(Value::as_str) {
                Some("camera.move") => {
                    exact_event_keys(object, &["seq", "type", "dx", "dz"])?;
                    let dx = bounded_delta(object.get("dx"))?;
                    let dz = bounded_delta(object.get("dz"))?;
                    x = x.checked_add(dx).ok_or("camera x overflow")?;
                    z = z.checked_add(dz).ok_or("camera z overflow")?;
                }
                Some("camera.reset") => {
                    exact_event_keys(object, &["seq", "type"])?;
                    x = 0;
                    z = 0;
                }
                _ => return Err("unsupported world event type".into()),
            }
            validate_camera_bounds(x, z, &world.bounds)?;
        }
        Ok(WorldReplayResult {
            event_count: self.events.len(),
            camera_tile_x: x,
            camera_tile_z: z,
        })
    }
}

fn exact_event_keys(object: &Map<String, Value>, expected: &[&str]) -> Result<(), String> {
    if object.len() != expected.len() || expected.iter().any(|key| !object.contains_key(*key)) {
        return Err("world event fields do not match the v1 contract".into());
    }
    Ok(())
}

fn bounded_delta(value: Option<&Value>) -> Result<i64, String> {
    let delta = value
        .and_then(Value::as_i64)
        .ok_or_else(|| "camera.move delta is invalid".to_string())?;
    if !(-1024..=1024).contains(&delta) {
        return Err("camera.move delta is outside its bounds".into());
    }
    Ok(delta)
}

fn validate_camera_bounds(x: i64, z: i64, bounds: &WorldBoundsV1) -> Result<(), String> {
    if x < bounds.min_x || x >= bounds.max_x || z < bounds.min_z || z >= bounds.max_z {
        return Err("replayed camera position leaves world bounds".into());
    }
    Ok(())
}

fn safe_integer(value: i64) -> bool {
    (-SAFE_INTEGER_MAX..=SAFE_INTEGER_MAX).contains(&value)
}

fn valid_world_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || *byte == b'-')
}

fn valid_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORLD_PACKAGE: &str = include_str!("../../../fixtures/world-package-v1.json");
    const WORLD_EVENTS: &str = include_str!("../../../fixtures/world-events-v1.json");
    const REPLAY_GOLDEN: &str = include_str!("../../../fixtures/world-replay-result-v1.json");

    #[test]
    fn accepts_valid_manifest() {
        let manifest = WorldManifest {
            schema_version: 1,
            world_id: "poc-world".into(),
            tile_size_metres: 64.0,
        };
        assert_eq!(manifest.validate(), Ok(()));
    }

    #[test]
    fn rejects_invalid_confidence_and_manifest_values() {
        assert!(Confidence::new(1.1).is_err());
        assert!(Confidence::new(f32::NAN).is_err());
        let manifest = WorldManifest {
            schema_version: 1,
            world_id: "world".into(),
            tile_size_metres: 0.0,
        };
        assert!(manifest.validate().is_err());
    }

    #[test]
    fn parses_and_validates_the_shared_world_package_fixture() {
        let world = WorldPackageV1::from_json(WORLD_PACKAGE).expect("valid world package");
        assert_eq!(world.world_id, "turing-demo-world");
        assert_eq!(world.tiles.len(), 4);
        assert_eq!(world.tile_size_meters, 64.0);
    }

    #[test]
    fn replays_the_shared_event_fixture_to_the_golden_camera_tile() {
        let world = WorldPackageV1::from_json(WORLD_PACKAGE).expect("valid world package");
        let result =
            WorldEventLogV1::replay_json(WORLD_EVENTS, &world).expect("valid event replay");
        let golden: Value = serde_json::from_str(REPLAY_GOLDEN).expect("valid replay golden");
        assert_eq!(golden["schema"], "turing.world-replay-result.v1");
        assert_eq!(golden["world_id"].as_str(), Some(world.world_id.as_str()));
        assert_eq!(
            result.event_count as u64,
            golden["event_count"].as_u64().unwrap()
        );
        assert_eq!(
            result.camera_tile_x,
            golden["camera_tile"]["x"].as_i64().unwrap()
        );
        assert_eq!(
            result.camera_tile_z,
            golden["camera_tile"]["z"].as_i64().unwrap()
        );
    }

    #[test]
    fn rejects_duplicate_json_keys_and_unknown_fields() {
        let duplicate = r#"{"schema":"turing.world-package.v1","schema":"shadow"}"#;
        assert!(WorldPackageV1::from_json(duplicate).is_err());
        let unknown = WORLD_PACKAGE.replace(
            "\"world_id\": \"turing-demo-world\"",
            "\"world_id\": \"turing-demo-world\", \"unexpected\": true",
        );
        assert!(WorldPackageV1::from_json(&unknown).is_err());
    }

    #[test]
    fn rejects_out_of_bounds_and_duplicate_tiles() {
        let world = WorldPackageV1::from_json(WORLD_PACKAGE).expect("valid world package");
        let mut outside = world.clone();
        outside.tiles[0].x = 99;
        assert!(outside.validate().is_err());
        let mut duplicate = world;
        duplicate.tiles.push(duplicate.tiles[0].clone());
        assert!(duplicate.validate().is_err());
    }

    #[test]
    fn rejects_event_gaps_unknown_fields_and_out_of_world_replay() {
        let world = WorldPackageV1::from_json(WORLD_PACKAGE).expect("valid world package");
        let gap = WORLD_EVENTS.replace("\"seq\": 1", "\"seq\": 4");
        assert!(WorldEventLogV1::replay_json(&gap, &world).is_err());
        let unknown = WORLD_EVENTS.replace(
            "\"type\": \"camera.reset\"",
            "\"type\": \"camera.reset\", \"dx\": 0",
        );
        assert!(WorldEventLogV1::replay_json(&unknown, &world).is_err());
        let outside = WORLD_EVENTS.replace("\"dx\": 1", "\"dx\": 99");
        assert!(WorldEventLogV1::replay_json(&outside, &world).is_err());
    }
}
