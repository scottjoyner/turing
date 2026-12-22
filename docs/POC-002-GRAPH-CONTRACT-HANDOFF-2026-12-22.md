# Turing POC 002 and graph-contract handoff

Date: 2026-12-22
Repository: https://github.com/scottjoyner/turing
Branch: research/sensorgraph-magnitude-bridge-20261222
Code baseline before this handoff: edb506bf800af107dd05165c5f8c046fc1b1ade5
Pull request: https://github.com/scottjoyner/turing/pull/1 (open; do not merge until review and all checks complete)

## Delivered

### POC 001 — synthetic streamed world
- Dependency-free browser canvas.
- Deterministic tile addressing, bounded neighborhood, eviction, fixed-step camera, pause/reset and logical residency counters.
- Synthetic data only; logical residency is not measured GPU/process memory.

### SensorGraph–Magnitude evidence bridge
- Exact SensorGraft Strata v1 envelope, schema and Magnitude golden receipt fixture.
- Browser verifier reproduces the domain-separated SHA-256 receipt encoding.
- Duplicate keys, unknown fields, altered receipts and trust elevation are rejected.
- Integrity success is not source authentication, freshness, completeness or authorization.
- No live SensorGraph/SensorGraft query adapter is implemented.

### POC 002 — WorldPackage and deterministic replay
- Versioned WorldPackage v1 schema and fixture.
- Right-handed, Y-up metre frame; finite tile-coordinate bounds; level-0 tile references; content-addressed tile asset paths.
- Four synthetic tile descriptor assets; manifest digests match the exact checked-in asset bytes.
- Strict JSON preflight rejects duplicate keys and unknown fields.
- Event-log v1 supports only camera.move and camera.reset, contiguous sequence numbers and bounded deltas.
- Replay rejects out-of-world positions and returns a deterministic final camera tile.
- Browser inspector fetches manifest, event log and tile assets, verifies each tile SHA-256 with WebCrypto, then renders the tile layout and replay result.

### Distributed graph foundation — contract/design stage only
- Architecture foundation and ADRs 0003–0007 define independent graph, contract/control, execution and trust planes.
- Draft JSON Schemas and fixtures cover graph event envelopes, partition snapshot vectors and scoped capabilities.
- Event envelopes describe per-partition epoch/sequence and causal parents; snapshot vectors carry per-partition watermarks and explicit completeness; capabilities are audience-, operation-, partition- and budget-scoped.
- Signature fields contain explicit all-A placeholders. They are shape fixtures, NOT valid signatures. No signature verification, capability enforcement, distributed query engine, partition consensus or ledger integration is implemented.

## Verification at handoff
- Node suite: 21/21 PASS.
- JSON Schema Draft 2020-12 validation: 6/6 schema/fixture pairs PASS via scripts/validate-schemas.py.
- Browser demo, fixture and asset HTTP routes served successfully from the local static server.
- GitHub Actions run 51163164158: browser and schema jobs PASS; Rust job was still in progress at last inspection.
- Local x1-370 has no rustc/cargo installed; Rust native/WASM qualification depends on the GitHub Actions Rust job.
- Manual visual inspection on a real browser/device remains outstanding.

## Known constraints
- The POC event log is intentionally tiny and is not a general simulation journal.
- WorldPackage v1 is level-0 only; hierarchical LOD/tiles require a later versioned contract.
- The four tile assets are synthetic descriptors, not terrain, mesh, splat or footage-derived geometry.
- SensorGraph evidence is locally verified against a golden receipt; it is not a live graph connection.
- The distributed graph docs/schemas are architecture and contract drafts, not a running distributed system.
- Preserve all source footage read-only; no production graph or fleet writes are authorized by these POCs.

## Next engineering steps
1. Close the Rust CI result; fix any rustfmt/clippy/native/WASM failures before claiming full CI qualification.
2. Implement WorldManifest, TileKey and event replay in Rust with exactly the same golden fixtures.
3. Compare native Rust and browser JS accept/reject and replay outputs; then compile the same core to wasm32 and compare again.
4. Add a deterministic local two-partition simulator: independent partition sequences, fenced owner epochs, cross-partition edge records, snapshot vectors, missing-range rejection and bounded federated reads.
5. Add durable local outbox/inbox and idempotent restart recovery before network transport.
6. Only then add signed canonical event bytes, key lifecycle, capability verification and a local ContractRegistry adapter.
7. Integrate SensorGraph through a read-only pinned snapshot adapter; Magnitude/Strata evidence remains integrity/provenance input, not authorization.
8. Keep renderer, graph protocol, storage, ledger adapter and WASM component ABI independently versioned.

Status: POC 001 and browser-side POC 002 are implemented. Distributed graph and Rust/WASM parity remain in progress. No production qualification is claimed.

## Preservation
- NAS directory: /nas/backups/turing-poc002-20261222/
- Archive: turing-poc002-source.tar.gz
- Archived repository commit: ce702ae9b027f9513d99f9d08233ab68ef525857
- Archive SHA-256: 669f6cf79bfb608714d657d0efd3dcb8f70933a16275d58f445cc9b5760aeaa4
- SHA256SUMS verification: PASS.

## CI closeout
- Pull-request workflow run 51163389674: browser, Rust and schema jobs PASS.
- Push workflow run 51163373551: Rust and schema jobs PASS; browser job was still in progress at handoff update.


## Rust parity closeout
- Rust turing-core now parses and validates WorldPackage v1 and event-log v1 using strict duplicate-key rejection, typed schema checks and bounded deterministic replay.
- Shared golden result fixture: fixtures/world-replay-result-v1.json, consumed by both browser and Rust tests.
- GitHub Actions run 51164670124 on commit 3ae4c9fd8bea008678a0835c8dfe3d4f7dc34330: rustfmt, Clippy, native Rust tests, wasm32 compilation, browser tests and schema validation all PASS.
- WASM compilation is qualified; browser instantiation/invocation is not yet implemented. Rust core validates content-addressed path/digest shape but does not read/verify tile asset bytes.
