# Turing roadmap

## POC 001 — Synthetic streamed world (current)
Deterministic tile addressing and bounded neighborhood; fixed-step camera; pause/reset; eviction; logical residency counters. Acceptance: browser works without network/external assets and deterministic tile tests pass.

## POC 002 — WorldPackage and replay
Versioned manifest/schema, fixture validation and append-only event trace. Golden trace comparison between browser host and Rust core. Reject unknown schemas, invalid bounds and missing assets.

## POC 003 — Rust/WASM kernel
Core IDs, coordinate frames, confidence, tile keys and manifest validation. Deterministic scheduler, cancellation, bounded queues, capability registry and resource accounting. Gate: native and browser WASM golden traces match.

## POC 004 — Spatial/render vertical slice
Scene API, camera, road surface, vehicle proxy, tile LOD and bounded streaming. Gate: stable frame-time and memory measurements on a declared browser/device matrix.

## POC 005 — Footage-to-world
Immutable manifests, reproducible extraction, calibration, pose/depth and multi-view alignment. Separate appearance assets from collision/navigation geometry; human review and uncertainty metrics.

## POC 006 — SensorGraph and agent context
Read-only snapshot adapter, provenance traversal and temporal/spatial retrieval. Agent outputs remain proposals behind host-side capability and policy gates.

Not in scope: open-world scale, production reconstruction, model distribution, multiplayer or autonomous writes to fleet systems.
