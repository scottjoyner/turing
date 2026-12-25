# Q8 local qualification evidence — 2026-12-25

Parent: 3d54dbb590a96b090ffd281f04888e54a1bec744. Recovered prior archive: 30/30 checksums verified. Node v22.16.0, OpenSSL 3.0.16, SQLite 3.49.1, Linux x64. Command: `node --experimental-sqlite --test *.test.mjs`.

Baseline: 145 passed, 0 failed. Final: 167 passed, 0 failed, 0 skipped. New: 22 tests, including independent signer subprocess transfer and recovery of exact committed result. Baseline log SHA-256: `b0bf9b8d4094e3de3a78a3d10f773433c0d41e79445695e6c017fa656e9387d1`. Final log SHA-256: `16d5471e75e58eabb6f15f495f272272df018fb5fccac04f6d8e91412295a9c4`. Logs are retained in the downloadable archive, not committed as machine-generated TAP output. Source blob hashes: `6dfe7d0fd77c7844cf740760f0e867245f8e4bf7` (implementation), `a1e716613a0dd4cfa0390f9edb057378be0e9eb8` (tests).

No Fleet Commander, NAS, GitHub Actions, Rust/WASM or physical-host execution. Synthetic keys and private test directories only. See SIGNED-RECOVERY.md for trust and replay limitations. Production HOLD.
