# Turing architecture

Turing is a portable world-runtime and graph-federation client. Its core is Rust; portable deterministic components target native and WASM/WASI. Browser/fleet hosts supply narrowly scoped capabilities. The graph protocol, storage backend, contract registry, cryptographic profile and renderer are separate interfaces with independent versions.

## Four independently versioned planes

1. **Graph data plane:** distributed graph identity, partition ownership, event streams, causal dependencies, snapshot vectors, bounded queries, provenance and content-addressed references.
2. **Contract/control plane:** canonical contracts, schemas, policy versions, signer registrations, capability grants/revocations, module identities and graph checkpoint commitments. A ledger may anchor these commitments.
3. **Execution plane:** deterministic Rust/WASM components, component interfaces, resource budgets and lifecycle.
4. **Trust/communication plane:** workload identity, signed event envelopes, authorization, key lifecycle, TLS and optional end-to-end encryption.

See [Distributed Graph Foundation](DISTRIBUTED-GRAPH-FOUNDATION.md) and ADRs 0003–0008.

## Ownership and adapters

- **Turing core/kernel:** stable IDs, coordinate frames, deterministic scheduling, resource budgets, capability checks, event replay, component lifecycle and world package validation.
- **Turing spatial/rendering:** scene API, spatial tiles, LOD, geometry references, camera, renderer abstraction and optional WebGPU.
- **Turing ingestion:** immutable source registration and offline reconstruction. Originals remain read-only.
- **SensorGraph:** semantic/sensor graph implementation and provenance/query semantics. Turing reads explicit versioned snapshots/events through an adapter; it does not couple to SensorGraph's physical storage.
- **FleetGraph:** candidate embedded graph/service implementation for fleet workloads. It is not assumed to be distributed consensus or a drop-in replacement for SensorGraph.
- **Magnitude/Strata:** deterministic planning, computational memory and evidence verification. They do not grant permissions or resource admission.
- **ContractRegistry/ledger adapter:** contract and policy commitments, key registration/revocation and checkpoint anchors. It is not the graph database and does not certify external-world truth.
- **Object storage/NAS:** immutable video, geometry, splat, voxel, model and checkpoint blobs. Graph records hold bounded metadata and verified content references.
- **Host runtime:** browser/fleet host owns DOM, GPU, filesystem, network, camera, clock and secure key custody. Guest components receive only explicit capabilities.

## Distributed graph semantics

- Logical node/edge identity is independent of partition placement and storage key.
- One authoritative writer per partition, fenced by a monotonically increasing owner epoch; replicas are read-only initially.
- Each partition has its own append-only sequence. There is no global total order by default.
- Cross-partition edges are explicit stable records with remote endpoint references.
- A distributed snapshot is a vector of per-partition high-water marks and checkpoint roots, bound to contract/policy versions.
- Queries declare fan-out, hop, visited-record, response-byte and deadline budgets; partial/stale results are labeled, never silently promoted to complete.
- Start with atomic single-partition writes and durable outbox/inbox for cross-partition workflows. Do not promise global ACID or arbitrary multi-master writes.
- CRDTs are limited to specifically declared commutative fields; they are not a generic graph conflict policy.

## Component manifests

Every graph object—note, world tile, geometry asset, model adapter or agent tool—is a versioned component. Its manifest pins the payload digest, schema digests, WIT/interface digests, dependencies, required capabilities, contract/policy reference and signer key ID. A host validates these references before execution or privileged exposure. Current Rust validation checks structure and invariants only; cryptographic signature verification and registry resolution are separate gates.

## WASM boundary

Rust owns portable domain logic and deterministic behavior. WASM is the portable component boundary, not a claim that every OS service or hardware driver runs inside WASM. CPU WASM is baseline; WebGPU and fleet accelerators are optional host capabilities. Use versioned component interfaces and explicit host imports. No ambient filesystem, network, device, clock or key access.

## Contract and trust semantics

The ledger anchors contract truth: canonical contract/schema digests, policy and module versions, signer/key registration, capability grants/revocations and graph checkpoint commitments. Raw graph records, footage, embeddings, geometry and secrets remain off-chain.

A ledger commitment proves acceptance of a digest under that ledger's rules. A hash proves byte integrity. A signature binds bytes to a key. Authentication identifies a key holder. Authorization grants a bounded action. None of these alone proves that a sensor observation or derived world geometry is true.

Use established cryptographic protocols and audited implementations. TLS 1.3 protects service transport; signed canonical event envelopes bind graph context and payload digests; HPKE/AEAD may protect end-to-end payloads. Key rotation, revocation, purpose separation and recovery are explicit. Never implement custom cryptography.

## Current vertical slices

- POC 001: deterministic synthetic tile world and bounded residency.
- POC 002: versioned WorldPackage, content-addressed tile verification and deterministic event-log replay are implemented in browser and Rust core. Browser suite 21/21 and Rust suite 13/13 pass in GitHub CI; wasm32 core check passes.
- SensorGraph evidence bridge: browser-side v1 receipt parity against Magnitude's golden fixture; this is not a live connector or authenticated source.
- Distributed graph foundation: Rust core includes the deterministic two-partition local simulation (fencing, cross-partition edge records, snapshot vectors, bounded partial reads and journal recovery). JS parity now covers placement, checkpoint/snapshot golden hashes, and bounded read semantics (complete/partial/missing/unknown/truncation) for golden fixtures. No network transport, replication, durable outbox/inbox, ledger integration or browser WASM runtime parity is implemented.

## Next vertical slice

1. Extend WorldPackage/event-log golden traces across native and browser WASM hosts, then add property/fuzz coverage for malformed assets and event streams.
2. Define and validate graph event envelope, partition snapshot vector and capability contracts.
3. ~~Build a deterministic two-partition local simulation with cross-shard edges and snapshot-vector reads.~~ (Rust local simulation in `graph_sim.rs`; browser/WASM parity pending.)
4. Add durable outbox/inbox, idempotent replay, network transport, owner transfer fault tests and authenticated envelope verification.
5. Add workload identity, signatures, TLS and key lifecycle.
6. Add a local ContractRegistry test adapter and checkpoint anchoring simulation.
7. Compile validators/query planner to WASM and compare native/WASM golden vectors.
8. Connect a read-only SensorGraph snapshot adapter and Magnitude evidence verification.