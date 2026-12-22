# Turing POC 002 — federated contract validation
Status: proposed implementation gate, 2026-12-22.
Baseline: e3aec346b069a450e93c6560af7b117268253412.

Implement a dependency-light Rust contract core, with browser WASM and native parity. Keep ledger, graph, transport and execution adapters replaceable.
1. Define bounded versioned WorldPackage and ComponentManifest; distinguish structural validation from cryptographic authentication.
2. Establish canonical encoding golden vectors and domain-separated SHA-256 commitments. Select reviewed signature libraries and standard envelope encoding in a separate ADR.
3. Verify issuer, audience, expiry, capability subset, revocation and independently persisted high-water state before admission. Unknown trust fails closed.
4. Bind graph namespace and revision plus Magnitude source pins and receipt references. Never infer authorization from graph content.
5. Demonstrate two isolated validators with identical fixtures; reject tampering, stale generations, missing artifacts, unknown schemas and unauthorized imports.
6. Add authenticated transport and partition tests only after local validation passes. Ledger adapter anchors contract commitments, not graph payloads.
7. Require native/WASM golden-vector parity, bounded allocation and independent replay tests before promotion.
8. Archive source, test logs, exact commits and SHA-256 manifests to NAS and knowledge repository every iteration.

No production deployment, live graph mutation, chain selection or new network listener. Resource gate: fresh host check before builds; x1-370 swap currently critically low (196 KiB). Use a separately admitted node or CI for compilation. 
