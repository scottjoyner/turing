# Turing POC 002B — native/WASI qualification, 2026-12-22
Source commit: scottjoyner/turing 61b66b4328b30c5fed304dce24ace0e2e84faaf7; file crates/turing-contract-core/src/canonical.rs.
Executed through Fleet Commander on xwing via SSH.
Native rustc --edition=2021 --test canonical.rs: 8/8 PASS.
WASI rustc --edition=2021 --target wasm32-wasip1 --test canonical.rs, Node 22 node:wasi preview1: 8/8 PASS.
Cases: audience_changes, generation_changes, domain, reject_empty, reject_duplicate, reject_overlong, reject_unsorted, stable.
This proves only test outcomes on the two runtimes, not cross-node byte-for-byte golden-vector equality.
Important limits: the encoder is not yet integrated into lib.rs; no canonical decoder, signature verification, SHA-256 commitment, trust roots, revocation, persisted antirollback or browser runtime. Production admission HOLD.
Next: wire module into crate, add golden vectors and independent byte comparisons, reviewed crypto and signature envelopes, then cross-node authenticated receipts.
