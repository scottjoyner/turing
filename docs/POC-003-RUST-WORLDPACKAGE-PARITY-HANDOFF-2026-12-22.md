# Turing POC 003 — Rust WorldPackage and replay parity

Date: 2026-12-22
Repository: https://github.com/scottjoyner/turing
Branch: research/sensorgraph-magnitude-bridge-20261222
Qualified commit: 3ae4c9fd8bea008678a0835c8dfe3d4f7dc34330

## Implementation

The Rust turing-core crate now implements the same WorldPackage v1 and deterministic event-log contract as the browser validator.

- Added serde/serde_json typed parsing with deny-unknown-fields structs.
- Added a recursive strict JSON deserializer that rejects duplicate object keys before typed decoding.
- Validates schema identifier, world ID, coordinate frame, finite tile size, safe integer bounds, tile count, level-0-only tile references, content-addressed asset paths, SHA-256 syntax, tile bounds and duplicate tile keys.
- Replays only camera.move and camera.reset events; requires contiguous sequence numbers, bounded integer deltas, exact event fields and in-world camera positions.
- Enforces package/event JSON byte limits and event/tile count limits.
- Added a shared world-replay-result-v1 golden fixture consumed by both JavaScript and Rust tests.

The Rust parser validates the manifest's content-addressed reference shape. Actual tile-byte SHA-256 verification is performed by the browser inspector and Node fixture test; the Rust core does not yet read tile files or verify their bytes.

## Qualification

GitHub Actions run 51164670124 on the qualified commit completed successfully:
- cargo fmt --all -- --check: PASS
- cargo clippy --workspace --all-targets -- -D warnings: PASS
- cargo test --workspace: PASS
- cargo check -p turing-core --target wasm32-unknown-unknown: PASS
- Browser Node tests: 21/21 PASS
- JSON Schema Draft 2020-12 schema/fixture pairs: 7/7 PASS

The local x1-370 environment still lacks rustc/cargo; Rust qualification was executed by GitHub Actions. WASM target compilation passed, but this crate is not yet instantiated or invoked inside the browser. Native/WASM output parity is not yet demonstrated at runtime.

## Boundaries

- This is synthetic WorldPackage data, not reconstructed terrain or a production renderer.
- SensorGraph evidence verification remains a local golden-receipt contract test, not a live connector.
- Distributed graph schemas/fixtures remain design contracts. Signature placeholders are not valid signatures; no signature verification, capability enforcement, distributed query engine, partition consensus or ledger integration is implemented.
- Preserve source footage read-only. No production graph or fleet mutation is part of this POC.

## Next steps

1. Add a WASM host adapter and invoke the Rust validator from the browser; compare its accept/reject and replay output with the JavaScript implementation against shared golden and adversarial fixtures.
2. Add asset-byte verification to a bounded host capability or keep it explicitly in the ingestion layer; never grant ambient filesystem/network access to the guest.
3. Implement a deterministic two-partition graph simulator with per-partition sequence, owner-epoch fencing, cross-partition edges, snapshot vectors and bounded queries.
4. Add idempotent outbox/inbox and restart recovery before any network federation.
5. Define canonical signing bytes, key lifecycle and capability verification using audited libraries before treating graph envelopes as authenticated.
6. Integrate SensorGraph through pinned, read-only snapshots; Magnitude/Strata evidence is provenance/integrity input, not authorization.

Status: Rust native tests and wasm32 compilation are CI-qualified. Browser invocation of the WASM module and distributed graph runtime remain future work.
