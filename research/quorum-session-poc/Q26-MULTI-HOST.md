# Q26 — Independent second-host qualification

Qualification date: 2026-12-26 Eastern / 2026-12-27 UTC. Native source commit a2a8261abe6b7afa55a2787256be35df8096e023, tree d309a7af07f5a79f368a922cade652672177ef91; Q25 patch published at f119b7abfcffa715c9304f34a5cac71fd299308c. The native history was restored from the previously verified Q25 NAS Git bundle, not merged into the reference branch.

| Check | x1-370 (Q25) | X-Wing (Q26) |
|---|---|---|
| Rust compiler | 1.98.1 | 1.96.0 |
| Native tests | 37/37 | 37/37 |
| Web tests | 59/59 | 59/59 |
| WASM runtime | PASS | PASS |
| Independent WASM build | PASS | Not run: target missing |

X-Wing independently compiled the exact locked native source. The initial offline attempt lacked serde 1.0.230. A bounded registry fetch and build in an isolated Cargo home succeeded with --locked and unchanged Cargo.lock (SHA-256 bcc6d013bba0843a6c6530a8ad1b74865f81926dfb4efb52d5d8c38654380bf3). Subsequent native vector extraction passed offline. The native JSON vector was byte-identical to x1-370's preserved result (SHA-256 12068902abc00f5b2c67ef7d07750c49028b9a50a8451b6ed6a3ede012f3cae2). The previously built WASM module (SHA-256 e24746f5a250c0b9fb7fe2b95254bbd328008ddbf34d9224b752628b7a5e1d08) ran on X-Wing against its independently generated native result: four positive checks, eight rejection checks, exact result equality. Directed frame SHA-256 4021303630035c94d586952ea0f233fe84cabb3ae598879eccd1a2101c2e08d5.

Reproduction: restore the exact Q25 bundle into a fresh workspace; provision a compatible Rust compiler and locked dependencies. Run cargo test --locked --workspace -j1 (offline where the cache is complete), then cargo test --offline --locked portable_directed_cross_partition_and_reverse -- --nocapture; extract Q25_NATIVE_RESULT into a JSON file. Run node --test web/*.test.js and node qualification/portable-directed-e2e.mjs with the verified wasm-bindgen JavaScript wrapper and native result JSON as arguments. Verify all retained artifacts before and after copying. Keep dependency versions fixed and use a separate Cargo home when fetching dependencies. Avoid shared production checkouts.

This establishes second-host native reproducibility and cross-host runtime parity for the preserved WASM artifact. It does not establish an independently compiled second-host WASM binary, distributed consensus, independent physical witness signing, live SensorGraph integration or production authorization. The fixture keys are synthetic. No toolchain installation, service restart, global SSH permission change, production routing or lockfile update was performed. Source and test behavior unchanged; this generation adds qualification evidence only. Production HOLD.
