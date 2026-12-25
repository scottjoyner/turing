//! Bounded world replay entry point for the WebAssembly host.
use crate::{WorldEventLogV1, WorldPackageV1};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn replay_world(package: &str, events: &str) -> Result<String, JsValue> {
    let world = WorldPackageV1::from_json(package).map_err(|e| JsValue::from_str(&e))?;
    let result = WorldEventLogV1::replay_json(events, &world).map_err(|e| JsValue::from_str(&e))?;
    Ok(serde_json::json!({
        "schema": "turing.world-replay-result.v1",
        "world_id": world.world_id,
        "event_count": result.event_count,
        "camera_tile": {"x": result.camera_tile_x, "z": result.camera_tile_z}
    })
    .to_string())
}

#[wasm_bindgen]
pub fn replay_batch(input: &str) -> Result<String, JsValue> {
    crate::kernel::replay_batch(input)
        .map(|value| value.to_string())
        .map_err(|error| JsValue::from_str(&error))
}
