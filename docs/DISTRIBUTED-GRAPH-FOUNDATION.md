# Distributed Graph Foundation

Status: architecture direction for Turing; proposal, not a distributed-system implementation.
Date: 2026-12-22.

## Executive decision

Treat the distributed graph as a first-class system boundary and protocol, not as "a graph database with replication." Turing should define a storage- and ledger-neutral graph federation contract. SensorGraph and FleetGraph remain independent implementations behind adapters until measured requirements justify a shared backend or a replacement.

The graph is the evolving, queryable world/context projection. The contract ledger is the authority for versioned agreements, identity/key registrations, capability grants and revocations, policy versions, and commitments to graph checkpoints. Neither system can prove that an observation is true merely because it is stored or committed.

## Four planes, separate authorities

1. **Graph data plane** — nodes, typed edges, temporal/spatial indexes, provenance, partition ownership, snapshots, event streams and materialized views. Large footage, point clouds, splats, voxel chunks and model weights live in content-addressed object storage; graph records hold bounded metadata and verified references.
2. **Contract/control plane** — canonical contract documents, schema digests, signer identities, capability policy, revocation state, module identities and checkpoint commitments. A ledger adapter can anchor commitments and provide finality. Keep the interface chain-neutral.
3. **Execution plane** — deterministic Rust components compiled to WASM/WASI where portable; browser host and fleet hosts expose narrow, versioned capabilities. The same domain component can run in different hosts, but device drivers, filesystems, GPU access, networking and key custody remain host responsibilities.
4. **Trust/communication plane** — workload identities, signed event envelopes, authorization, key rotation/revocation, encrypted transport and optional end-to-end encryption. A valid signature authenticates a signer/key, not the truth of a sensor's claim.

## Distributed graph model

### Identity and ownership

- Use explicit network, tenant, namespace and object identity fields. Do not rely on process-local counters or hash truncation for globally unique identity.
- Keep stable logical node and edge IDs separate from physical shard IDs and storage keys.
- Every partition has an explicit owner and a monotonically increasing fencing epoch. Only the current owner may author authoritative mutations for that partition.
- Partition by a stable, versioned placement function over a declared partition key. Placement changes are migrations with dual-read/verified-cutover, never silent reinterpretation.
- Store cross-partition edges as first-class records with stable edge IDs and explicit endpoint references. Maintain bounded adjacency indexes on both endpoints; do not pretend a cross-shard edge is a local pointer.

### Events, snapshots and consistency

- Each partition has its own append-only sequence and durable high-water mark. Do not invent a global total order across independent partitions.
- Events carry schema version, partition ID, partition epoch, sequence, event ID, causal parents/dependencies, actor/key ID, timestamp metadata, payload digest and signature/attestation references.
- A distributed snapshot is a vector of per-partition high-water marks plus the contract/policy versions used to interpret it. A query must state its snapshot vector and resource budget.
- Local reads may be strongly snapshot-consistent within one partition. Multi-partition reads are only as consistent as the declared vector and dependency closure; stale or incomplete partitions must be visible to the caller.
- Start with single-writer-per-partition, fenced epochs and read-only replicas. Fail closed on epoch regression, conflicting owner claims, missing sequence ranges or divergent checkpoint roots.
- Support atomic writes within one partition first. Cross-partition workflows use durable outbox/inbox, idempotency keys and explicit saga/compensation semantics. Do not promise global ACID until a concrete use case justifies consensus cost and failure modes.
- CRDTs are candidates only for explicitly commutative fields (for example, selected counters or set-like annotations). They are not a blanket conflict-resolution strategy for arbitrary graph topology, ownership, geometry or contract state.

### Query federation

- Query plans declare partitions, maximum hops, fan-out, visited nodes/edges, response bytes, deadline and snapshot vector before execution.
- Partition-local operators run near data; cross-partition operators exchange bounded typed pages, not unbounded graph dumps.
- Every result carries provenance, partition generation, freshness and completeness status. Partial results must never masquerade as complete results.
- A query budget is a security and availability boundary, not just a performance hint.

## Contract ledger: what is truth?

The ledger is the source of truth for **contracts and commitments**, not for every graph fact.

It may register or anchor:
- canonical contract and schema hashes;
- signer/workload identity keys and key rotations;
- capability grant, expiry and revocation commitments;
- policy and module digests;
- graph checkpoint roots and partition high-water vectors;
- dispute/evidence references and governance decisions.

Keep raw graph records, sensor footage, embeddings, private metadata and secret material off-chain. A chain transaction can establish that a particular commitment was accepted under a ledger's consensus rules; it cannot establish that the underlying camera observation, geometry, model output or external statement is true.

Build a `ContractRegistry` interface before selecting a chain. A local deterministic test registry is the first implementation. A future ledger adapter must declare finality, reorganization, availability, privacy, fees, data retention, upgrade and recovery behavior. Do not bind WorldPackage, graph event formats or WASM ABI to a chain vendor.

## Cryptographic and zero-trust profile

- Transport: TLS 1.3 with workload identity and mutual authentication for service-to-service connections.
- Message authenticity: canonical, versioned event bytes signed by registered workload keys. Bind signatures to network, tenant, namespace, partition, epoch, sequence, schema and payload digest to prevent cross-context replay.
- End-to-end encryption: use a vetted HPKE profile when intermediaries must not read payloads; use standard AEAD and KDF constructions. Never invent a cipher, signature scheme, key derivation or nonce strategy.
- Key lifecycle: key IDs, purpose separation, validity windows, rotation, revocation, recovery and compromise procedures are part of the contract model.
- Authorization: short-lived, audience-bound capabilities scoped to operations, namespaces, partitions, object classes, resource budgets and expiry. Authentication does not imply authorization.
- Integrity: content-addressed artifacts and signed manifests. Hashes detect changes; signatures bind a digest to a key; neither alone proves source truth.
- Algorithm agility: wire formats identify a cryptographic suite by registered ID and version. Do not bake a single library API or algorithm into the graph storage schema.
- Browser and WASM environments use a host-provided crypto/key capability or an audited portable implementation. Secret keys are not stored in ordinary graph records or exposed to untrusted modules.

## WASM portability: precise boundary

The portable target is the deterministic domain component, not the entire physical machine.

- Rust domain logic, validators, query planners, codecs, policy evaluators and deterministic simulation kernels should compile natively and to WASM.
- Define host interfaces with versioned WIT/component contracts. Keep imports explicit and capability-granted.
- Filesystem, network, GPU/WebGPU, cameras, clocks, hardware accelerators, secure enclaves and OS process management are host adapters. A WASM component may request a narrow operation; it does not receive ambient access.
- CPU WASM is the baseline. GPU acceleration is optional and must have a deterministic/reference path.
- Keep component ABI, graph protocol, ledger adapter and storage engine independently versioned.

## Integration boundaries

- SensorGraph: semantic/sensor graph implementation and read/query interface. Turing consumes explicit snapshots/events through an adapter; no direct storage coupling.
- FleetGraph: candidate local embedded graph/service implementation for fleet-scale data. Its existing prototype is not distributed consensus or a drop-in SensorGraph replacement.
- Magnitude/Strata: planning, computational memory and evidence verification; never authority to grant capabilities or mutate the ledger.
- Turing: world package, deterministic execution, spatial/temporal runtime, WASM component host and graph-federation client.
- Object storage/NAS: immutable source and derived binary assets, with hashes and retention policy. NAS is not a live distributed database quorum.
- Ledger adapter: contract/checkpoint commitments and revocation; never a graph query engine.

## Phased delivery

1. **Contract-first local prototype:** define identity, event envelope, partition epoch, snapshot vector, capability and contract reference schemas. Validate and replay one partition locally.
2. **Two-partition simulation:** route nodes and edges to two local stores; test cross-partition adjacency, bounded federated query, snapshot vector, missing ranges and owner fencing. No network service required yet.
3. **Durable local federation:** outbox/inbox, idempotent replay, restart recovery, checkpoint manifests and independent verification.
4. **Authenticated transport:** workload identities, signed events, TLS 1.3, capability enforcement and key rotation tests.
5. **Read-only replica:** replicate one partition, verify checkpoint roots and reject stale/divergent replicas.
6. **Ledger test adapter:** anchor signed contract/policy and graph checkpoint commitments in a local deterministic registry; only then compare real ledger choices.
7. **WASM component integration:** compile validators/query planner and a deterministic world component to WASM; execute with no ambient capabilities.
8. **Scale and fault qualification:** partitions, network partitions, leader loss, replay, skew, key revocation, ledger unavailability, partial results and resource exhaustion.

## Explicit non-goals until proven

No global ACID, arbitrary multi-master writes, global total ordering, unrestricted Cypher across shards, blockchain-backed graph storage, tokenization of graph facts, automatic trust promotion, public data publication, or claim that every OS/GPU/network subsystem runs inside WASM.

## First acceptance tests

- Two partitions accept independent monotonic sequences without requiring a global sequence.
- A cross-partition edge is discoverable from either endpoint and is not duplicated on replay.
- A snapshot vector identifies exact per-partition generations.
- Missing sequence, stale epoch, duplicate event ID with changed content and conflicting owner all fail closed.
- Query fan-out, hop count, result bytes and deadline are enforced before/while work runs.
- Revoked key/capability is rejected at the policy version specified by the contract.
- A valid checkpoint commitment does not elevate source-reported evidence into authenticated truth.
- Native and WASM validators produce identical accept/reject results for the same golden vectors.

## Contract artifacts added in the first design pass

Draft v1 JSON Schemas and fixtures now exist for:

- `schemas/graph-event-envelope-v1.schema.json` — partition epoch/sequence, event identity, causal parents, payload digest, contract reference, signer and clock uncertainty.
- `schemas/graph-snapshot-vector-v1.schema.json` — sorted per-partition owner epochs, high-water sequences and checkpoint roots, plus explicit complete/partial status.
- `schemas/graph-capability-v1.schema.json` — audience/subject, operation and partition scope, hard query budgets, validity window, nonce, policy reference and issuer.

The fixtures use an all-`A` placeholder in signature fields. They are shape/contract fixtures only and MUST NOT pass cryptographic verification. The current Node tests check fixture invariants; JSON Schema conformance is separately checked with Python `jsonschema` in the development qualification. No signature, capability, consensus or distributed query implementation is claimed yet.

These schemas are intentionally a first draft. Before a wire protocol is frozen, specify canonical signing bytes (prefer a deterministic encoding), domain separation, signature suite registry, key lifecycle, causal-parent rules, partition placement/migration and snapshot completeness algorithm. JSON is the human-readable diagnostic form, not implicitly the signed byte representation.

## Candidate interoperable crypto profile (not yet frozen)

Use these standards as the initial interoperability candidates, subject to browser/runtime support and a formal threat review:

- Canonical signed representation: deterministic CBOR following RFC 8949. JSON remains the readable/debug representation; signatures cover canonical bytes, never ad-hoc JSON serialization.
- Service transport: TLS 1.3 (RFC 8446), mutual workload authentication and explicit service identity. A SPIFFE-style workload identity is a candidate for fleet-to-fleet identity, not a hard dependency in the wire schema.
- Event and capability signatures: Ed25519 (RFC 8032) with key IDs and purpose separation. Signature suite IDs are versioned and registry-controlled.
- End-to-end encryption: HPKE (RFC 9180), initially evaluating X25519/HKDF-SHA256 with a standard AEAD such as ChaCha20-Poly1305 or AES-GCM.
- Key derivation: HKDF-SHA256 (RFC 5869); content integrity uses SHA-256 in the current fixtures.
- Secret custody: host key store/HSM/secure enclave where available; guest WASM receives signing/decryption operations, not raw long-lived private keys.

This is a candidate profile, not an implementation claim or a mandate to force one suite into every environment. Define downgrade protection, suite negotiation, nonce handling, key rotation/revocation, recovery and cross-runtime golden vectors before production. Use audited libraries and protocol implementations only.

## Component manifests: every node carries verifiable dependencies

A graph node is not an untyped bag of properties. Notes, world tiles, geometry,
model adapters and agent tools are components with a versioned manifest.
`schemas/graph-component-manifest-v1.schema.json` binds a stable component
identity/type/version to its payload digest, schema and WIT/interface digests,
dependency component IDs and payload hashes, required capabilities,
ContractRegistry reference and signer key ID.

The graph stores relations/provenance; object storage stores large payloads;
the manifest is the small verification envelope. A host validates the
manifest, contract policy, signer/revocation state, schemas, interfaces and
dependency digests before it executes or exposes the component. The ledger
anchors contract/manifest commitments, not the payload.

ADR 0008 records this boundary. The fixture signature is deliberately invalid.
The schema and Rust parser validate structure only; canonical signing bytes,
cryptographic verification, registry resolution, dependency fetching and
capability admission remain separate gates.

## Component manifest Rust parser

The Rust core now validates component payload digests, schema/interface pins,
dependency IDs/hashes, capability declarations, contract references and
signer shape. It rejects self-dependencies and duplicate references. The
signature remains a placeholder and is not verified. The component-manifest
parser is awaiting the latest native/WASM CI run.
