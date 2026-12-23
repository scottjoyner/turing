# Turing roadmap

## POC 001 — Synthetic streamed world
Deterministic tile addressing and bounded neighborhood; fixed-step camera; pause/reset; eviction; logical residency counters. Acceptance: browser works without network/external assets and deterministic tile tests pass.

## POC 002 — WorldPackage and replay
Versioned manifest/schema, content-addressed tile asset verification, fixture validation and deterministic event trace. Browser validation/replay is committed and covered by the 21/21 passing Node suite. Native Rust golden-trace parity remains pending until a Rust toolchain is available.

## POC 003 — Graph federation contracts
Define canonical event envelope, partition identity/owner epoch, causal dependencies, cross-partition edge references, snapshot vector, capability scope and contract reference. JSON fixtures are developer-readable; signed bytes use one canonical encoding. No live distributed service.

## POC 004 — Two-partition local simulation
Status: Rust local simulation implemented in `turing-core::graph_sim` (deterministic placement, two independent stores, owner fencing, cross-partition edges, snapshot vectors, bounded reads with explicit partial/truncated results, journal recovery and negative tests). Native tests and wasm32 compilation pass locally/CI; browser WASM invocation, durable outbox/inbox, network transport and consensus remain deferred.

## POC 004b — Cache-stable bias overlay (agent context)
Status: contract/prototype on PR #3. Bias overlay is a versioned, append-only-evidence, late-bound artifact (stable prefix digest + overlay ref). JS/Rust selection/render/self-correction parity; CLI and browser demo. Not wired into a live model session.

## POC 005 — Rust/WASM kernel
Core IDs, coordinate frames, graph envelope validation and WorldPackage validation. Deterministic scheduler, cancellation, bounded queues, capability registry and resource accounting. Gate: native and browser WASM golden traces match. CI Rust toolchain is available; the WASM component host remains to be implemented.

## POC 006 — Durable graph federation
Single-writer-per-partition fencing, read-only replica, outbox/inbox, idempotent replay, checkpoint manifest, recovery and fault injection. No multi-master or global ACID claim.

## POC 007 — ContractRegistry and crypto
Local deterministic registry first; canonical contract/policy digests, signer key IDs, capabilities, revocation and checkpoint anchoring. TLS 1.3 workload identity, signed event envelopes and key lifecycle. Compare ledger adapters only after interface tests.

## POC 008 — Spatial/render vertical slice
Scene API, camera, road surface, vehicle proxy, tile LOD and bounded streaming. Gate: stable frame-time and memory measurements on a declared browser/device matrix.

## POC 009 — Footage-to-world
Immutable manifests, reproducible extraction, calibration, pose/depth and multi-view alignment. Separate appearance assets from collision/navigation geometry; human review and uncertainty metrics.

## POC 010 — SensorGraph and agent context
Read-only snapshot adapter, provenance traversal and temporal/spatial retrieval. Magnitude/Strata verifies computational evidence; agent outputs remain proposals behind host-side capability and policy gates.

Not in scope until qualified: global ACID, arbitrary multi-master writes, global total ordering, unrestricted Cypher across shards, blockchain-backed graph storage, open-world scale, production reconstruction, model distribution, multiplayer or autonomous writes to fleet systems.