# Turing architecture contract

Status: proposed foundation; not production-qualified.
Date: 2026-12-22

## Design thesis

Turing is a portable, browser-native world computer. It ingests immutable real-world media, derives multi-resolution spatial representations, streams bounded world regions, simulates deterministic state transitions where possible, and hosts constrained AI agents. The game is an application of this engine, not the architecture's organizing boundary.

The system is federated: nodes validate independently, exchange authenticated references and bounded graph deltas, and continue under explicit partition policies. No single always-online coordinator is required for local validation.

## Separate planes

- Contract/control: versioned schemas, component identities, trust roots, capability policy, revocation, compatibility and signed release metadata. A narrowly scoped append-only ledger may anchor contract hashes, signer events, revocations and checkpoint commitments.
- World/data: footage manifests, derived geometry, voxel/occupancy hierarchies, splat assets, road topology, temporal observations and SensorGraph relationships. Bulk data belongs in content-addressed object stores and local caches, not on-chain.
- Execution: Rust domain logic compiled to WebAssembly components; deterministic scheduler, bounded queues, resource metering, replay and host adapters.
- Inference: sandboxed WASM inference runtime and model-specific kernels. Hardware acceleration is an optional, explicitly granted host capability.
- Presentation: browser UI, WebGPU/WebGL, input, audio and device APIs. Browser APIs remain host capabilities, not ambient WASM authority.

Do not collapse these planes into one database, blockchain, daemon or monolithic WASM module.

## Authority boundaries

| Concern | Authority | Turing integration |
|---|---|---|
| Contract identity, signer policy, revocation | Governed contract registry / trust roots | Verify signed manifests and policy snapshots |
| Spatial/context entities and provenance | SensorGraph | Versioned read-only snapshot/query adapter initially |
| Incremental plans, dependency invalidation, receipts | Magnitude / Strata | Typed plan and receipt interfaces |
| Source bytes and custody | Original source storage + immutable manifests | Read-only ingest; content hashes and custody references |
| Derived world assets | Content-addressed asset store | Immutable versioned assets and lineage |
| Runtime execution | Turing kernel | Capability-checked WASM components |
| Agent intent | Agent runtime | Untrusted proposals; host-side policy decides |
| Authorization | Host policy + verified capability grants | Never inferred from graph similarity or model output |

A hash proves byte equality with a known digest, not producer identity, truth, completeness, authorization or freshness.

## Federation model

Each node owns its local execution and cache state. Cross-node exchange is explicit and typed:
1. Identify peer and trust domain.
2. Authenticate transport using a standard, reviewed protocol.
3. Authorize the requested operation against a scoped capability.
4. Exchange signed, versioned manifests and bounded deltas.
5. Verify schema, signatures, source pins, sequence/generation and resource limits before accepting.
6. Persist accepted events locally and return a receipt.
7. Reconcile conflicts according to the data type's declared semantics.

Use causal metadata and explicit conflict policies. CRDTs are appropriate only for data types whose merge operation is proven. Geometry, ownership, permissions and contract state must not be made eventually consistent by default. Partition behavior is a per-operation policy: read-local, queue, reject or require quorum. No implicit global consistency promise.

## Contract ledger: narrow and replaceable

Candidate commitments include schema and interface digests; approved component/model manifest digests; trust-root and signer-key lifecycle events; revocation and policy version events; federated checkpoint commitments and witnessed monotonic sequence values.

Never put footage, embeddings, graph payloads, model weights, per-frame events or high-rate simulation state on-chain. Keep full artifacts off-chain, content-addressed and independently retrievable. A ledger commitment does not prove artifact availability or safety.

Start with signed manifests plus a local append-only transparency log and independent witness checkpoints. Add distributed consensus only when a concrete multi-operator trust requirement, threat model, governance model and operational budget justify it. Keep the ledger adapter replaceable; do not couple core APIs to one chain or token model.

## WebAssembly and component model

Rust is the primary systems language. Keep domain logic portable and dependency-light; build native test targets and WASM targets from the same source where practical. Define versioned component interfaces with explicit imports/exports, canonical serialization, bounded memory, fuel/deadline limits, cancellation and capability grants.

Separate browser wasm32-unknown-unknown modules using explicit browser host bindings from WASI/component-model modules for portable non-browser workloads. Native host services provide OS, storage, device drivers and accelerator access only through explicit imports.

"Everything compiles to WASM" is a portability objective for portable logic, not a claim that kernels, drivers, filesystems, network stacks or GPUs themselves become WASM. Do not make a universal binary ABI promise before selecting and qualifying the component runtime and interface version.

## Spatial representation

Preserve multiple representations with distinct semantics: source media and calibration; appearance representation (including Gaussian splats); geometry and occupancy representation (voxel/octree or other hierarchical structures); navigation and collision representation (roads, surfaces, collision proxies); semantic/temporal SensorGraph representation.

Do not treat splats as collision geometry or voxels as a complete visual representation. Use multi-resolution tiles, explicit coordinate reference frames, units, transforms, uncertainty and source lineage. Stream bounded regions and keep derived artifacts reproducible.

## Agent and inference safety

Models propose typed actions; they do not receive ambient filesystem, network, graph-write, signing or device authority. A deterministic host gate validates identity, schema, capability, freshness, source references, budgets and preconditions. Signing keys remain outside guest memory unless a reviewed key service exposes a narrowly scoped signing operation. No component may self-grant capabilities.

Inference may be nondeterministic. Record model/runtime/weights/quantization, input provenance references, execution environment and output digest where useful. Never claim deterministic replay of model outputs unless established. Keep agent proposal, policy decision and committed world mutation as separate events.

## Security baseline

- Use vetted TLS 1.3 / mutually authenticated transport and established signature/key-agreement primitives; no custom cryptography.
- Separate identity, authentication, authorization, integrity, freshness and confidentiality claims.
- Domain-separate signatures and hashes; include schema, purpose, issuer, audience, sequence and expiry in signed envelopes.
- Protect monotonic high-water state with an independently administered witness or hardware-backed mechanism where anti-rollback is required.
- Enforce quotas before allocation/decompression; reject oversized, deeply nested, stale and unknown-version inputs.
- Default deny; least privilege; explicit revocation and key rotation.
- Treat peer, graph, model and imported file content as untrusted until validated.
- Preserve original footage read-only; apply privacy/rights review before distribution.

## First implementation sequence

1. Freeze this architecture contract as proposed ADRs; do not select a chain.
2. Define WorldPackage and ComponentManifest schemas with versioning, size bounds, content digests and golden fixtures.
3. Implement Rust validation and deterministic canonicalization; native tests first, then WASM parity.
4. Add a read-only SensorGraph snapshot adapter pinned to explicit graph revision and namespace.
5. Define a Magnitude receipt-reference interface without embedding the full journal or duplicating execution internals.
6. Implement local signed envelopes and a local append-only transparency log; test replay, revocation, rollback and malformed input.
7. Only then evaluate peer federation and a ledger/witness implementation.
8. Add inference and rendering acceleration after resource metering and capability isolation.

## Non-goals until separately qualified

No production chain, token, consensus network, public peer discovery, automatic fleet federation, live graph writes, model-weight marketplace, multiplayer authority or autonomous real-world control is authorized by this document.
