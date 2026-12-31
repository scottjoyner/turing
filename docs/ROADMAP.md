# Turing roadmap

## POC 001 — Synthetic streamed world
Deterministic tile addressing and bounded neighborhood; fixed-step camera; pause/reset; eviction; logical residency counters. Acceptance: browser works without network/external assets and deterministic tile tests pass.

## POC 002 — WorldPackage and replay
Versioned manifest/schema, fixture validation and append-only event trace. Golden trace comparison between browser host and Rust core. Reject unknown schemas, invalid bounds and missing assets. Current local worktree has an uncommitted browser implementation with 14/14 tests passing; preserve and review before committing.

## POC 003 — Graph federation contracts
Define canonical event envelope, partition identity/owner epoch, causal dependencies, cross-partition edge references, snapshot vector, capability scope and contract reference. JSON fixtures are developer-readable; signed bytes use one canonical encoding. No live distributed service.

## POC 004 — Two-partition local simulation
Two independent local stores; deterministic node/edge placement; cross-shard adjacency; bounded fan-out; vector snapshots; explicit partial results; stale epoch, missing sequence, duplicate/tamper and restart tests.

## POC 005 — Rust/WASM kernel
Core IDs, coordinate frames, graph envelope validation and WorldPackage validation. Deterministic scheduler, cancellation, bounded queues, capability registry and resource accounting. Gate: native and browser WASM golden traces match. Requires toolchain and component host.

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

## R56 integration checkpoint (research)
R56A/R56B.1 canonical merge and R56B.2 browser-shell adapter advance POC 008; actual browser and local regression evidence must be recorded separately. Next gate: bounded multi-partition geometry streaming, budget/eviction and deterministic navigation across partition changes. POC 009 real footage and POC 010 live graph integration remain unqualified.

## R56C.1 integration gate
Explicit resident-set loading, reuse, eviction and atomic failure behavior implemented in the top-level spatial runtime. Next R56C.2: camera-directed selection, bounded staging/peak memory accounting and exact authority-issued multi-partition catalog vector; then compression and scene-graph receipt integration. Synthetic split artifacts are qualification fixtures, not newly authority-issued partitions.

## R56C.2 integration gate
Camera-directed automatic residency and transactional movement implemented in the existing browser engine. The renderer and TURMESH1 contracts remain canonical. Remaining: peak memory measurement, larger worlds, visibility/LOD planning, authoritative catalog publication, graph-native receipts and real footage. Nearest-region selection may omit visible geometry and is a bounded research policy, not a completeness guarantee.

## R56C.3 integration gate
Lossless compressed transport and staging economics implemented in the canonical browser runtime. Raw and gzip transport qualified against the same historical fixture and previous reference frames. Next R56C.4: coherent authority-issued catalog vector, then graph-native scene receipts and measured planning economics. Peak process memory, geometric compression, full visibility, real media and production remain unqualified.

## R56C.4A checkpoint
Consumer-side coherence integrated and qualified for raw and gzip transport. R56C.4B authority-issued batch region export remains outstanding; do not mark this milestone complete. Continue from the canonical implementation and qualify producer-to-browser parity before graph integration.

## Convergence checkpoint — 2026-12-30
See [verified branch inventory](CONVERGENCE-20261230.md). R56C.4B/C and D.1–D.2F are no longer missing research implementations: published cumulative candidate lineage exists, but canonical integration is pending. Blood 001T diverges and requires explicit reconciliation. Recover local R56C.5 and preserve its regression evidence. Merge only after actual merged-tree qualification; no production promotion or new qualification is implied by this documentation update.

## R56 source convergence checkpoint
Merged R56C.4B/C, R56D.1–D.2F, Blood through 001T and recovered R56C.5 into a single research tree. Fresh 47/47 root, 14/14 authority, three actual browser runs (39 controls; 147456 exact pixel comparisons), fresh region-batch oracle (678 faces, 16384 pixels, seven refusals). Next: native cross-repository merged-tree regression, Blood WASM adapter qualification, Rattle/Strata/Seismic admission reconciliation, real footage, independent host and full cumulative qualification. Production HOLD.
