# Integration and authority matrix

Status: proposed; interfaces not yet implemented.

| System | Owns | Exposes to Turing | Must not become |
|---|---|---|---|
| SensorGraph / SensorGraft | Entity identity, typed relationships, temporal/spatial context, provenance | Pinned read-only snapshots, bounded queries, signed/versioned deltas later | Renderer state store, model cache, authorization oracle |
| Magnitude / Strata | Plans, dependency graph, invalidation, incremental decisions, execution receipts | Plan identity, source-pin inventory, receipt references and verification results | Graph database, UI state, trust-root authority |
| Turing kernel | World package validation, deterministic scheduling, resource accounting, event replay, capability checks | Versioned component APIs and host policy decisions | Blockchain, general-purpose database, unrestricted agent |
| Inference runtime | Model execution and bounded inference outputs | Typed proposal/result envelopes with model/runtime provenance | Identity provider, policy engine, signer |
| Contract registry / witness | Trust roots, component approvals, revocations, schema/policy commitments, monotonic witness state | Verification decisions and signed checkpoint receipts | Bulk asset store or world graph |
| Content-addressed asset store | Immutable source/derived bytes and manifests | Hash-addressed reads, availability metadata | Authority for semantic truth or authorization |
| Browser host | DOM, input, graphics/audio APIs, persistence prompts | Explicit capability imports | Implicitly trusted WASM guest |

## Required envelope fields

Every cross-node or component message should eventually carry schema identifier and version; message type and purpose; issuer and audience; component/peer identity; source snapshot and provenance references; sequence/generation and expiry where applicable; payload digest and bounded payload length; signature or authenticated-channel binding; capability context and policy version.

Exact cryptographic encoding and key lifecycle are intentionally deferred to a security ADR and implementation review. Do not invent a wire format ad hoc.

## First acceptance tests

1. Unknown schema and unsupported version rejected before allocation.
2. Oversized and deeply nested payload rejected within configured limits.
3. Wrong audience, revoked signer, invalid signature and expired envelope rejected.
4. Replayed sequence and lower generation rejected against independently persisted high-water state.
5. Same-version conflicting source pin rejected.
6. Stale SensorGraph snapshot invalidates dependent derived computation.
7. A graph edge or model proposal cannot grant a capability.
8. WASM guest cannot access filesystem/network/device APIs without explicit imports.
9. Native and WASM canonicalization match golden vectors.
10. Missing asset availability is UNKNOWN, not silently treated as present.
