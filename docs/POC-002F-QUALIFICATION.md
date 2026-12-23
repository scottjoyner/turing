# Turing POC 002F — qualification receipt (2026-12-22)
Executor Fleet Commander, X-Wing; source commit 9291700fabe35e05f78ef641d1dad76abe2ad126.
Native `cargo test --offline --locked`: 19/19 PASS, including local signed admission/restart/replay/tamper and generation store tests.
WASI `cargo test --offline --locked --target wasm32-wasip1 --no-run`: COMPILE PASS.
Node WASI preview1 execution: FAIL. Aborted on admission::tests::signed_restart_replay_and_tamper (RuntimeError: unreachable); rerun with /tmp preopen and TMPDIR also FAIL. No WASI runtime PASS claim.
Likely filesystem/temp-directory integration issue, not diagnosed. Needs isolation of failing filesystem operation and host capability contract. Do not silently exclude failed test and claim full parity.
Independent second node, key provisioning, concurrent writers, key rotation and revocation across restarts NOT TESTED.
Production admission HOLD. Native-only prototype; no safe distributed authorization or cross-process atomicity.
