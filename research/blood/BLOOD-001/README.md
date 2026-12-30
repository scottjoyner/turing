# BLOOD-001 — reproducible compiler-dependency baseline

This historical benchmark and its independent rerun are preserved alongside MFCK-046, the existing Blood-to-Turing WASM shadow. The baseline measures synthetic DAG evaluation, not Blood compiler performance. It ran in an isolated Linux environment using Python 3.13.5 and Go 1.23.2; both runs compared 65,536 values, passed 64/64 cross-language cases and detected omitted invalidation in 64/64 cases. Both reproduced identical fixture SHA-256. Blood and Rust were not executed in this benchmark. MFCK-046 separately records existing WASM shadow evidence.

## Reproduce offline
Copy baseline.py and main.go into a disposable writable directory, then run python3 baseline.py (without Python optimization flags). Go builds using no third-party dependencies and with network module retrieval disabled. The script generates fixtures.json, dag-go and receipt.json. Compare the fixture SHA-256 with SHA256SUMS.original. The committed receipt files are immutable historical observations; do not run in place and overwrite them. The generated 1.3 MB fixture is omitted from Git; regenerate deterministically. No timing ratio is a qualification claim.

## Upstream research
- Blood: https://github.com/anomalyco/blood (observed dev pin 5ef84b095e291cbdfd22fcb68bb6727911fd5e90)
- Bloodshot: https://github.com/anomalyco/bloodshot (observed dev pin 49b0ee264a039d4220026524b552a0f10b439f08)
- Review pinned source and release provenance before building. Bloodshot's documented version and Blood dev may differ. Keep independent toolchains/stores.

## Turing compiler direction
1. Define a language-independent, versioned graph of definitions, typed interfaces, effects, source digests, dependency edges, toolchain identity, target and build configuration.
2. Derive candidate invalidation and test-selection sets after a semantic edit; require full independent verification for qualification. Missing or uncertain dependency data means full recomputation. Compare exact receipts against fresh builds. Never authorize test skipping from advisory data.
3. Treat Blood native/WASM as an experimental backend behind an explicit adapter, alongside Rust/WASM. Preserve Turing's established authoritative world outputs. Continue the existing MFCK-046 tile shadow and extend to bounded pure kernels, graph queries and deterministic replay.
4. Bind artifacts and semantic observations to canonical receipts. SensorGraph owns durable evidence, Magnitude plans verification work, and Strata/Seismic independently admit execution. No parallel authoritative graph or scheduler.
5. Qualify cold/warm build time, memory, artifact bytes, recovery, exact result parity and verified agent tasks per total inference token. Fixed prompts, fixed models, randomized order and blind oracles; report failures and uncertainty.
6. Only promote a backend after independently reproduced builds, native/WASM equivalence, rollback and negative controls. No automatic production enablement.

## Evidence boundaries
Original and replay receipt timings are separate observations. The original full archive also includes the generated fixtures and original internal README; public Git preserves source, receipts and fixture digest rather than host-specific notes or generated files. No new Blood compilation, browser deployment, or production changes were performed for this checkpoint. NAS preservation requires a confirmed mounted filesystem and checksum verification.
