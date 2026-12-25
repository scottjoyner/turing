# Q9 local qualification evidence — 2026-12-25

Parent: c92a91fb366782d267c0cd5d380ea8b3240efadb. Recovered prior archive: 37/37 checksums verified. Node v22.16.0, OpenSSL 3.0.16, SQLite 3.49.1, Linux x64. Command: `node --experimental-sqlite --test *.test.mjs`.

Baseline: 167 passed, 0 failed. Final: 187 passed, 0 failed, 0 skipped. New: 20 tests, including separate exporter subprocess receiving only recipient public key and exact committed result recovery. Baseline log SHA-256: `b6575be0d7a91cefce715615d1b8dbec6ad7cc59764b4bf153b1243e05069d81`. Final log SHA-256: `3f6af8bae89828fe73c59247bcf4051a3e238d857dac5af6ec77f928b820d6db`. Logs are retained in the local archive, not committed as machine-generated TAP output. Source blob hashes: `333755d0a81c4142be368a3eed24a80ec0864cab` (implementation), `f9fdaed98c51a55001c0b38d1d299b32af7fdce4` (tests).

No Fleet Commander, NAS, GitHub Actions, Rust/WASM or physical-host execution. Synthetic keys and private test directories only. Experimental X25519/HKDF/AES-GCM composition, not HPKE or audited production cryptography. See ENCRYPTED-RECOVERY.md for metadata exposure, replay and key-compromise limitations. Production HOLD.
