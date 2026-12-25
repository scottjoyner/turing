# R32–R33 authenticated depth journal

From the research workspace, with Node 22 and WASM-capable clang/wasm-ld:

    sh web/poc013/build.sh
    node --test web/depth-journal/test.mjs

Create a private mode-0700 directory on a trusted local filesystem supporting atomic hard links and fsync. Supply a caller-owned HMAC-SHA256 CryptoKey, a unique stream name, fusion bytes and their trusted SHA-256. Start at `genesis()`; preserve each returned journal head separately from the journal. `append(frame, hash, expectedHead)` authenticates and replays the admitted prefix, validates the new frame, writes and fsyncs a temporary record, publishes using a no-overwrite hard link, then fsyncs the directory. Each record binds the module digest, frame digest, and reconstructed series head. `recover(expectedHead)` checks the exact authenticated prefix and rebuilds the world. `recover(expectedHead,{allowPending:true})` may return one authenticated successor with `pending:true`; explicitly adopt that new head outside the journal before appending. Never trust a head read from the journal alone. Concurrent cooperating writers cannot overwrite an existing sequence slot. Each record is capped at 24 KiB and the journal at 16 frames. Orphan `.pending-*` files after process death are ignored; only unlink them during exclusive offline maintenance, never edit them (they may be hard links to committed records). The public fixture key is only for tests.

This is local POSIX filesystem reference code, not distributed consensus, hardware-backed antirollback, power-loss qualification, or independent execution attestation. The caller owns key and head persistence, and must not reuse stream/key across independent worlds. The trusted private directory must not be replaced concurrently. Replay is intentionally bounded but inefficient; there is no compaction or automatic orphan cleanup. The test phase callback exists solely to inject process death. No production deployment.
