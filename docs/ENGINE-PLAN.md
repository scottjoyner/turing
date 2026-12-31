# TURING — Browser-Native World Engine

Architecture and execution plan | 2026-12-22 | Status: proposal / research scaffold

Turing is a browser-first 3D world-construction and simulation engine. It converts user-supplied real-world video into navigable, multi-resolution world representations. The ambition is an open-world driving/simulation experience; the system is a compute/runtime platform first, and the game is its first demanding application.

## Foundational design correction

The distributed graph is a first-class project concept and protocol, not merely a storage backend. Turing should define federation semantics before selecting a database or ledger. Graph data, contract authority, execution and cryptographic trust must remain independent and connected only by versioned contracts and verifiable references.

The contract ledger is authoritative for agreements, schemas, policies, key registrations, capability grants/revocations and checkpoint commitments. It is not the source of truth for raw observations or every graph fact. The distributed graph stores evolving world/context state and provenance; object storage holds large binary assets. A signed/anchored digest does not make the underlying observation true.

## Architecture decisions

1. Rust is the primary systems language; deterministic domain components target native and WASM/WASI. JavaScript/TypeScript is the thin browser host.
2. WASM is a portable sandboxed component boundary, not a replacement for OS, filesystem, network, GPU, sensor or secure-key host services.
3. CPU WASM is the portability baseline; WebGPU and fleet accelerators are optional capabilities.
4. Ingestion, reconstruction, simulation, graph federation and agent reasoning share versioned contracts, not mutable global state.
5. SensorGraph remains the semantic/sensor graph implementation consumed through a read-only adapter; FleetGraph is a candidate embedded graph/service backend, not assumed to provide distributed semantics.
6. The graph protocol defines stable identities, per-partition event sequences, owner fencing, causal dependencies, snapshot vectors, cross-partition edges and bounded federated queries.
7. The contract ledger is chain-neutral and stores/anchors contract and policy commitments, identity/key lifecycle, capability grants/revocations and graph checkpoint roots. Raw footage, graph payloads, embeddings and secrets stay off-chain.
8. TLS 1.3, signed canonical event envelopes, scoped short-lived capabilities and optional HPKE end-to-end encryption provide a standards-based zero-trust direction. No custom cryptography.
9. Derived assets carry source hashes, calibration, timestamps, transforms, model/version metadata, confidence and lineage. Originals are immutable.
10. Hierarchical spatial cells and LOD are fundamental; stream only what camera, simulation and agent queries need.
11. Fail closed on uncertain geometry, missing graph ranges, stale owner epochs, incomplete snapshots and insufficient permissions.

## Product layers

- Browser shell/editor: scene API, timeline, asset browser, drive/map view, agent console, WebGPU preferred with WebGL2 fallback.
- Runtime kernel: deterministic clock, scheduler, event journal, task graph, resource budgets, capability/security model and asset VFS.
- Graph federation: partition identities, event envelopes, snapshot vectors, bounded query routing, checkpoint manifests and replication adapters.
- Spatial/rendering: scene graph, spatial tiles, geometry, occupancy, LOD and streaming.
- Ingestion: immutable registration, hashing, decode, sampling, calibration, pose/depth, alignment and reconstruction.
- SensorGraph adapter: versioned semantic/provenance snapshots and graph query results.
- ContractRegistry: canonical contract/policy resolution, signer/key lifecycle, capability/revocation checks and checkpoint commitments.
- Agent runtime: graph retrieval, Magnitude/Strata verification, LLM proposal, schema validation and policy gate.
- Simulation: road graph, vehicle, collision/navigation proxies, traffic and deterministic replay.
- Object storage: immutable footage and derived binary geometry; graph holds content-addressed references.

## Roadmap

0. Architecture contract, distributed graph model, threat model, data contracts and integration inventory.
1. Kernel/browser proof: Rust/WASM core, bounded scheduler, event journal, capabilities, synthetic tiled world and replay.
2. Graph contract proof: event envelope, partition owner epoch, snapshot vector, cross-shard edge and capability schemas.
3. Two-partition simulation: deterministic routing, bounded federation, partial-result signaling, idempotent replay and restart recovery.
4. Authenticated graph fabric: workload identity, signed events, TLS 1.3, key rotation/revocation and scoped capabilities.
5. Contract truth: local ContractRegistry, contract/schema/policy digests, checkpoint commitments and ledger adapter comparison.
6. Spatial vertical slice: scene API, vehicle, roads, collision proxies, LOD and memory/frame budgets.
7. Footage-to-world: immutable ingest, camera calibration, pose/depth, multi-view alignment, splat appearance plus separate navigation geometry.
8. SensorGraph/Magnitude integration: read-only graph snapshots, provenance traversal, evidence verification and deterministic agent context.
9. Bounded WASM inference and agent loop, CPU/WebGPU comparison and adversarial policy tests.
10. One bounded drivable route with traffic, navigation and replay.
11. Scale only after measured budgets, fault/security/rights review and backup/restore drills.

## Acceptance principles

A demo is not qualification. Report build, test, browser, device, performance, consistency and data-quality results separately. Preserve raw footage. Existing SensorGraph/Magnitude/Strata systems remain authoritative for their own domains. No production deployment or fleet service mutation is implied.

## Open decisions

Partition key and rebalancing; graph identity namespace; causal/snapshot vector format; ledger technology/finality; cryptographic suite registry; coordinate reference strategy; geometry/voxel/splat formats; WASI component runtime; physics engine; model family/quantization and distribution terms.

## R56 convergence — spatial vertical slice
The browser shell now consumes the canonical selection-authority mesh export through the shared TURMESH1 codec and bounded perspective renderer (web/spatial-runtime.js). Artifact replacement is transactional, invalid input preserves the prior world, and superseded loads cannot publish. This is a historical synthetic spatial world adapter, not the final WASM scene kernel. Next: verified partition streaming and eviction, scene/graph receipts, then footage-derived worlds.

## R56C.1 — partition residency integrated
The canonical browser host now stages a trusted historical manifest and explicit resident partition set, validates canonical TURMESH1 artifacts, retains reusable decoded partitions and atomically swaps the combined scene only after rendering succeeds. Limits: 32 catalog entries, 8 resident partitions, 1.5 MB aggregate encoded bytes, 65,536 vertices, 32,768 faces. Report retained decoded array bytes separately from encoded lengths; neither measures peak process memory. Current scope is manually selected, disjoint regions with one cell scale, not a live distributed catalog or cross-partition seam reconstruction.

## R56C.2 — camera-directed transactional residency
The top-level runtime now coordinates camera movement, deterministic nearest-region planning, artifact admission, eviction and rendering in one transaction. The policy ranks closed XZ region bounds by squared distance with stable ID tie-break, admits a nearest prefix subject to count and encoded-byte budgets, and refuses an empty selection. It is not a frustum, occlusion or complete coverage planner. Stable residency reuses the entire combined geometry. Failed or concurrent navigation leaves the previous admitted camera and frame intact. R56C.3 should measure staging and compression economics; R56C.4 must consume a true authority-issued multi-partition catalog vector.

## R56C.3 — lossless transport and staging accounting
Partition transport optionally uses gzip without changing canonical geometry or provenance. The existing residency manager checks transport length, bounds output to the trusted canonical length, then invokes the unchanged pinned decoder. Camera budgeting continues to use uncompressed canonical bytes. Telemetry distinguishes actual transport read bytes, canonical read bytes, new decoded bytes, retained typed arrays, and staging decoded arrays (old resident arrays plus newly decoded arrays and new combined arrays). This is logical array accounting, not peak RSS or decompressor workspace. Stable resident geometry avoids both expansion and reconstruction. The existing coplanar compression experiment remains separate because its renderer parity has not been qualified.

## R56C.4A — consumer-side receipt coherence
All manifest members must describe one completed selection/frame/catalog receipt and one state/object digest. This extends the existing browser residency manager; the original authority and canonical per-artifact verification remain unchanged. The manifest is still independently trusted input, not an authority-issued multi-region export, signature, or live freshness assertion. Next gate is actual authority-side batch region export under a single verified snapshot, followed by graph receipts.

## Canonical convergence decision — 2026-12-30
The [convergence inventory](CONVERGENCE-20261230.md) reconciles the actual Git lineage and the separately qualified R56C.4B/C through D.2F and Blood 001T research candidates. Keep one engine: the reconstruction producer, pinned historical catalog, bounded browser residency and transport, native graph metadata, measured Magnitude advice, and separately authorized Strata execution are explicit linked layers. Do not mark candidate capabilities merged before merged-tree qualification. R56C.5 staging-budget local work must be recovered and reconciled, not silently lost. The verified canonical executable baseline remains R56C.4A; this update is documentation only.

## R56 convergence — integrated source checkpoint
The cumulative R56D.2F source and Blood 001T research lineage have been merged with the canonical proposal and recovered R56C.5 budget. V2 catalog verification remains mandatory when an external pin is supplied. Staging budget is a conservative decoded-array cap (default 6 MB); the original external-pin argument is retained, with an additional optional policy for manual loads. Blood comparisons remain advisory and cannot select resident geometry or grant admission. The existing browser UI uses the default staging budget; no user-configurable budget UI is qualified. Native graph, Magnitude and Blood examples are retained as research source and historical evidence, not claims of deployed cross-repository integration. See convergence qualification evidence for the fresh merged-tree results and outstanding gates.
