# Turing

**A browser-native world computer.** Turing is a Rust/WASM runtime and browser environment for building, rendering, simulating and understanding persistent spatial worlds.

## POC 001 — synthetic streamed world

Open [web/index.html](web/index.html) in a modern browser, or serve the repository root:

    python3 -m http.server 8000

Then visit http://localhost:8000/web/. The demo renders a deterministic synthetic tile world, selects a bounded neighborhood around a moving camera, evicts distant tiles, and exposes logical tile-residency counters. No external assets, network calls or third-party runtime are required.

## Run tests

    npm test

## Repository map

- crates/turing-core — initial Rust domain types and validation contract.
- web/ — dependency-free browser POC and deterministic tile selection.
- docs/ENGINE-PLAN.md — project architecture and execution plan.
- docs/ARCHITECTURE.md — system boundaries and integration strategy.
- docs/ROADMAP.md — staged delivery and acceptance gates.
- docs/SECURITY.md — threat model and default-deny policy.
- docs/decisions/ — architecture decision records.

The Rust workspace is the intended systems foundation. Rust/WASM build qualification is pending until a Rust toolchain is available on the build host. Browser POC is not a reconstruction pipeline, game, production renderer or performance qualification.

## Principles

Preserve source footage; hash-link derived assets; keep uncertainty explicit; stream bounded world regions; make simulation/replay deterministic; keep agent proposals separate from authorized state changes. SensorGraph remains authoritative for world/context graph data, and Magnitude/Strata remain authoritative for planning and verification.

## Continuous integration
GitHub Actions checks browser tests and JavaScript syntax, plus Rust formatting, linting, native tests and the wasm32-unknown-unknown build.

## SensorGraph–Magnitude interoperability POC

The first bridge gate is documented in `docs/SENSORGRAPH-MAGNITUDE-BRIDGE.md`.
It verifies the existing SensorGraft Strata evidence v1 envelope against
Magnitude's checked-in golden receipt. This is a local contract/parity test,
not a live graph connector, authenticated source, or production integration.
Run `npm test` to exercise both the tile-world and evidence-contract tests.

## POC 002 — WorldPackage and deterministic replay
Run python3 -m http.server 8000 from the repository root and open http://localhost:8000/web/world-package-demo.html. The browser validates a versioned manifest, verifies every synthetic tile asset by SHA-256, and replays an ordered camera event log. This is a synthetic contract POC; it does not ingest real footage or connect to a live SensorGraph service.