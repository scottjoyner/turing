use crate::graph_sim::GraphSimulator;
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
pub fn graph_sim_snapshot(
    journal: &str,
    completeness: &str,
    created_at_unix_ms: u64,
) -> Result<String, JsValue> {
    let sim = GraphSimulator::recover(journal).map_err(|e| JsValue::from_str(&e))?;
    let ids = sim.partition_ids();
    let id_refs: Vec<&str> = ids.iter().map(String::as_str).collect();
    let snapshot = sim
        .snapshot_vector(&id_refs, completeness, created_at_unix_ms)
        .map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&snapshot).map_err(|e| JsValue::from_str(&e.to_string()))
}
