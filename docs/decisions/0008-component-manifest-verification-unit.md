# ADR 0008: A versioned component manifest is the graph object verification unit

Status: Accepted as architecture direction; schema v1 is a draft.

Decision: every executable or structured graph object (including notes, schemas, world tiles, geometry, model adapters and agent tools) is referenced through a versioned component manifest. The manifest binds a stable component ID/type/version to the payload digest, schema digests, WIT/interface digests, dependency component IDs and payload digests, required capabilities, contract/policy reference and signer key identity.

The graph stores relationships and provenance. Object storage stores large payload bytes. The manifest is a small verifiable envelope; a node must not execute, render privileged content or expose a component until the host validates its manifest, schema/interface versions, dependency digests, contract policy, signer status and requested capabilities.

Rationale: this makes components portable and independently verifiable without making the graph database, blockchain, renderer or WASM host the owner of their schemas. A note is just one component type; the same envelope can describe a world tile, a model adapter, a geometry chunk or a tool.

Trust boundary: the v1 schema/fixture and Rust parser validate structure and references only. Signature verification, canonical signing bytes, registry resolution, dependency fetching and capability admission are separate gates. The sample signature is intentionally invalid and must not be accepted as authenticated.

Consequences:
- Component manifests and payloads are content-addressed and versioned independently.
- ContractRegistry resolves allowed schema/interface/policy digests.
- Ledger anchors manifest/contract commitments, never raw payloads or secret data.
- WASM modules receive only host-granted capabilities declared and approved by policy.
- Unknown schema/interface versions and missing dependencies fail closed.
