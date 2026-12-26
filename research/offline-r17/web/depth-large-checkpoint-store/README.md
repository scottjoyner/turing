# R49A — immutable checkpoint publication candidate

From research/offline-r17 run node --test --test-concurrency=1 web/depth-large-checkpoint-store/store.test.mjs with Node 22.

openCheckpointStore({dir,journal,maxEntries}) expects a separate private directory and a caller-trusted R48 journal capability exposing recoverCheckpoint(bytes,head). publish(bytes,head) verifies before writing, synchronizes a private temporary file, publishes an immutable exact-head filename via a no-overwrite hard link and synchronizes the directory before acknowledgement. An identical verified retry is idempotent; conflicting bytes refuse rather than replace. load(head) reads bounded bytes and repeats journal verification; there is no automatic latest-head discovery. Caller must retain the exact independently trusted journal head.

Limits: 84 to 262740 bytes per checkpoint, at most 64 scanned entries, same-instance exclusion. Inventory admission is not a global quota under concurrent writers. Use separate private directories, quiescent journal during verification/publication, cooperative local writers, and a trusted verifier; a malicious verifier invalidates the trust boundary. No atomic journal/checkpoint transaction, generation fencing, garbage collection, auto adoption or physical power-loss qualification. Journal advancement can make historical checkpoints unusable for the current exact-head verifier. The existing frame replay remains the independent audit.

The five local filesystem tests use a synthetic SHA-256 verifier, not actual TURLCP01 frames or the full R48 journal. Real WASM integration and full branch qualification are pending. Production HOLD.
