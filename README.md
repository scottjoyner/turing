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

The contract ledger is authoritative for agreements, schemas, policies, key registrations, capabilities and graph checkpoint commitments—not raw graph data or the truth of sensor observations. Graph partitions use explicit ownership epochs, per-partition event sequences, causal parents and snapshot vectors. Every graph object (note, tile, geometry asset or agent tool) is a versioned component manifest pinning payload, schema, interface, dependency, capability and contract references. The first implementation target is a deterministic two-partition local simulation, not a public network or chain deployment.

### Deterministic two-partition local simulation

`crates/turing-core/src/graph_sim.rs` implements the local protocol testbed: versioned deterministic placement, two independent partition stores, owner-epoch fencing, contiguous per-partition sequences, duplicate event-ID rejection, causal-parent checks, first-class cross-partition edge records, SHA-256 checkpoint commitments, snapshot vectors, bounded federated neighborhood reads with explicit partial/truncated/unknown results, and deterministic journal recovery. This is a local simulation only—signatures remain shape-validated placeholders, and there is no network transport, consensus, durable production store, ledger adapter or browser WASM runtime parity yet.

## SensorGraph–Magnitude interoperability POC

The bridge is documented in [SENSORGRAPH-MAGNITUDE-BRIDGE.md](docs/SENSORGRAPH-MAGNITUDE-BRIDGE.md). It verifies the existing SensorGraft Strata evidence v1 envelope against Magnitude's golden receipt. This is a local contract/parity test, not a live graph connector, authenticated source, or production integration.

## Run tests

    npm test
    cargo test --workspace

## Demos

    node web/graph-sim-cli.js query fixtures/graph-sim-golden-v1.json --root 00000000000000000000000000000001 --now-ms 1797960000000
    node web/bias-overlay-cli.js --overlay fixtures/bias-overlay-v1.json --events fixtures/bias-events.jsonl --scope host:x1-370/build --now-ms 1798762000000 --limit 8

The browser test suite covers tile selection, WorldPackage validation/replay, SensorGraph receipt parity and distributed-graph/component-manifest contract fixtures. The Rust suite covers the core validators plus the deterministic two-partition graph simulation and recovery journal.

## Repository map

- `crates/turing-core` — Rust domain types, contract validators and deterministic graph simulator (`graph_sim.rs`).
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

The Rust workspace is the intended systems foundation. Rust native tests, rustfmt, Clippy and wasm32 compilation are CI-qualified; the two-partition simulator is currently native-tested only and is not yet invoked through browser WASM. Browser POCs are not a production renderer, distributed graph, reconstruction pipeline or performance qualification.

## Principles

Preserve source footage; hash-link derived assets; keep uncertainty explicit; stream bounded world regions; make simulation/replay deterministic; keep agent proposals separate from authorized state changes. SensorGraph remains the semantic/sensor graph implementation consumed through an adapter; FleetGraph is a candidate local backend. Magnitude/Strata provide planning and evidence verification, not authorization. The contract ledger anchors contract truth, not external-world truth.