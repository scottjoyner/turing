# Turing

**A browser-native world computer.** Turing is a Rust/WASM runtime and browser environment for building, rendering, simulating and understanding persistent spatial worlds.

## POC 001 — synthetic streamed world

Open [web/index.html](web/index.html) in a modern browser, or serve the repository root:

    python3 -m http.server 8000

Then visit http://localhost:8000/web/. The demo renders a deterministic synthetic tile world, selects a bounded neighborhood around a moving camera, evicts distant tiles, and exposes logical tile-residency counters. No external assets, network calls or third-party runtime are required.

## POC 002 — WorldPackage and deterministic replay

Run `python3 -m http.server 8000` from the repository root and open [the WorldPackage demo](http://localhost:8000/web/world-package-demo.html). The browser validates a versioned manifest, verifies every synthetic tile asset by SHA-256, and replays an ordered camera event log. This is a synthetic contract POC; it does not ingest real footage or connect to a live SensorGraph service.

## Distributed graph direction

The distributed graph is a first-class protocol, not simply a database replication feature. Start with [the Distributed Graph Foundation](docs/DISTRIBUTED-GRAPH-FOUNDATION.md) and ADRs 0003–0007. Turing separates graph data, contract/control, WASM execution and cryptographic trust into independently versioned planes.

The contract ledger is authoritative for agreements, schemas, policies, key registrations, capabilities and graph checkpoint commitments—not raw graph data or the truth of sensor observations. Graph partitions use explicit ownership epochs, per-partition event sequences, causal parents and snapshot vectors. The first implementation target is a deterministic two-partition local simulation, not a public network or chain deployment.

## SensorGraph–Magnitude interoperability POC

The bridge is documented in [SENSORGRAPH-MAGNITUDE-BRIDGE.md](docs/SENSORGRAPH-MAGNITUDE-BRIDGE.md). It verifies the existing SensorGraft Strata evidence v1 envelope against Magnitude's golden receipt. This is a local contract/parity test, not a live graph connector, authenticated source, or production integration.

## Run tests

    npm test

The browser test suite currently covers tile selection, WorldPackage validation/replay, SensorGraph receipt parity and distributed-graph contract fixtures.

## Repository map

- `crates/turing-core` — initial Rust domain types and validation contract.
- `web/` — dependency-free browser POCs and contract tests.
- `schemas/` — versioned JSON Schema contracts.
- `fixtures/` — golden data and replay vectors.
- `docs/ENGINE-PLAN.md` — project architecture and execution plan.
- `docs/ARCHITECTURE.md` — system boundaries and integration strategy.
- `docs/DISTRIBUTED-GRAPH-FOUNDATION.md` — federation, consistency, ledger and trust model.
- `docs/ROADMAP.md` — staged delivery and acceptance gates.
- `docs/SECURITY.md` — threat model and default-deny policy.
- `docs/decisions/` — architecture decision records.

## Build status and boundaries

The Rust workspace is the intended systems foundation. Rust/WASM build qualification is pending until a Rust toolchain is available on the build host. Browser POCs are not a production renderer, distributed graph, reconstruction pipeline or performance qualification.

## Principles

Preserve source footage; hash-link derived assets; keep uncertainty explicit; stream bounded world regions; make simulation/replay deterministic; keep agent proposals separate from authorized state changes. SensorGraph remains the semantic/sensor graph implementation consumed through an adapter; FleetGraph is a candidate local backend. Magnitude/Strata provide planning and evidence verification, not authorization. The contract ledger anchors contract truth, not external-world truth.


## Rust WorldPackage parity
The Rust core now parses and validates the same WorldPackage v1 and event-log contract, including duplicate-key rejection and deterministic replay. GitHub Actions qualifies rustfmt, Clippy, native tests and wasm32 compilation. The WASM module is compiled but not yet instantiated in the browser.

## Admitted spatial runtime (R56B.2)
Open [web/spatial-world.html](web/spatial-world.html) from the repository HTTP server. Load a canonical TURMESH1 artifact and its independently retained admission pin; navigate the same bounded perspective engine used by R56B.1. Historical geometry only: no live freshness, real-media, WebGL or production claim. The original synthetic tile runtime remains available.

## Partitioned spatial runtime (R56C.1)
The admitted world page also accepts a trusted historical partition manifest and a selected set of ID.bin artifacts. The shared runtime reuses unchanged decoded partitions, evicts unselected partitions and renders one bounded combined scene. Manual selection only; no live federation or automatic camera streaming. For reproducible synthetic transport fixtures, use web/spatial-partition-fixture.mjs with a qualified historical world directory.

## Camera-directed residency (R56C.2)
Open the admitted spatial world page, select all catalog artifacts and choose Open camera-streamed world. The existing navigation controls now select the nearest XZ regions within the chosen resident limit and encoded-byte budget. Camera and geometry commit together; a stable resident set reuses combined decoded arrays. Manual mode remains available.

## Compressed partition transport (R56C.3)
The same spatial application accepts raw ID.bin or gzip ID.bin.gz partition artifacts. Trusted manifest entries optionally declare transport: {codec: "gzip", bytes: N}; bytes still denotes the canonical uncompressed length. The fixture generator accepts a third argument gzip and retains raw transport when compression is not beneficial. The canonical TURMESH1 digest and receipt are checked after bounded expansion.

## R56C.4A — coherent historical partition admission
The existing spatial runtime checks the complete trusted manifest for one common completed selection, frame, catalog, state hash and object digest before reading any partition. Mixed or malformed receipts are refused even for nonresident regions; previously admitted frames remain intact.
