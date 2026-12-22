# ADR 0009 — Portable trust boundaries

Status: proposed; no production trust claim.

Distributed graph federation is a primary product boundary, not a renderer feature. Portable domain logic targets Rust and WebAssembly; native execution is a reference/test host. Networking, GPU, durable storage and private key custody are explicit host interfaces, not ambient guest privileges.

Contract authority is a replaceable registry backed eventually by a ledger. Pin registry identity, network, contract version and digest; distinguish finality, freshness and revocation. Offline or unavailable authority yields an explicit indeterminate result, never an implicit grant. Keep raw graph payloads and secrets off-chain.

Each note, world asset or executable component is admitted only after independent checks of canonical manifest bytes, signature, signer scope, payload and dependency digests, contract policy and capability budget. A structurally valid manifest is not an authenticated component. Use vetted cryptographic libraries; evaluate COSE and deterministic CBOR with cross-runtime vectors before freezing the wire format. TLS protects transport; workload identity and per-operation authorization remain separate. End-to-end encryption is an explicit payload policy.

Next experiment: two independent partitions, deterministic local registry, cross-partition causal references, stale epoch rejection, missing dependency rejection, revoked signer rejection and explicit partial snapshots. Compare native and WASM traces. No live ledger or network deployment until these gates pass.
