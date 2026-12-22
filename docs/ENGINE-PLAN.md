# TURING — Browser-Native World Engine

Architecture and execution plan | 2026-12-22 | Status: proposal / research scaffold

Turing is a browser-first 3D world-construction and simulation engine. It converts user-supplied real-world video into navigable, multi-resolution world representations. The ambition is an open-world driving/simulation experience; the system is a compute/runtime platform first, and the game is its first demanding application.

## Architecture decisions
1. Rust is the primary systems language; WebAssembly is the portable execution boundary. TypeScript/JavaScript is the thin browser host.
2. CPU WASM is the portable baseline; WebGPU is optional. Heavy reconstruction begins offline/import-side.
3. Ingestion, reconstruction, simulation, rendering and agent reasoning share versioned contracts, not mutable global state.
4. SensorGraph remains the authoritative world/context graph. Magnitude/Strata provide planning and evidence-grounded reasoning, not authorization or resource admission.
5. Derived assets carry source hashes, calibration, timestamps, transforms, model/version metadata, confidence and lineage. Originals are immutable.
6. Hierarchical spatial cells and LOD are fundamental; stream only what camera, simulation and agent queries need.
7. Fail closed on uncertain geometry and permissions.

## Product layers
- Browser shell/editor: scene API, timeline, asset browser, drive/map view, agent console, WebGPU preferred with WebGL2 fallback.
- Runtime kernel: deterministic clock, scheduler, event journal, task graph, resource budgets, capability/security model and asset VFS.
- Spatial/rendering: scene graph, spatial tiles, geometry, occupancy, LOD and streaming.
- Ingestion: immutable registration, hashing, decode, sampling, calibration, pose/depth, alignment and reconstruction.
- SensorGraph: typed entities, temporal/spatial relationships, provenance and compact references to geometry assets.
- Agent runtime: SensorGraph retrieval, Magnitude/Strata verification, LLM proposal, schema validation and policy gate.
- Simulation: road graph, vehicle, collision/navigation proxies, traffic and deterministic replay.

## Roadmap
0. Architecture contract, threat model, data contracts and integration inventory.
1. Kernel/browser proof: Rust/WASM core, bounded scheduler, event journal, capabilities, synthetic tiled world and replay.
2. Spatial vertical slice: scene API, vehicle, roads, collision proxies, LOD and memory/frame budgets.
3. Footage-to-world: immutable ingest, camera calibration, pose/depth, multi-view alignment, splat appearance plus separate navigation geometry.
4. SensorGraph read-only snapshot integration, provenance traversal and deterministic graph deltas.
5. Bounded WASM inference and agent loop, CPU/WebGPU comparison and adversarial policy tests.
6. One bounded drivable route with traffic, navigation and replay.
7. Scale only after measured budgets, security/rights review and backup/restore drills.

## Acceptance principles
A demo is not qualification. Report build, test, browser, device, performance and data-quality results separately. Preserve raw footage. Existing SensorGraph/Magnitude/Strata systems remain authoritative for their own domains. No production deployment or fleet service mutation is implied.

## Open decisions
Browser support floor; coordinate reference strategy; geometry/voxel/splat formats; WASI component runtime; physics engine; model family/quantization and distribution terms.
