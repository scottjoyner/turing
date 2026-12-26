# R48A — larger resident spatial world with authenticated frame replay

From research/offline-r17:

    sh web/depth-chunks/build.sh
    node --test --test-concurrency=1 web/depth-large/test.mjs

Additive candidate: the original R38 WASM projector and TURDEP01 frames feed a copy-on-write sparse map of fixed 8^3 chunks. Each chunk uses a 512-element uint32 counter array (2048 bytes), with up to 128 resident chunks and 65536 occupied voxels. Signed coordinates remain [-128,128) on each axis; 16 frames and 4096 samples per frame remain unchanged. This extends resident capacity, not coordinate reach or session length. Binary little-endian chunk IDs and counters in sorted order produce a deterministic digest; the state digest binds projector, capacity, cell size and accepted counts. The in-memory world exposes countAt and voxels; journal recovery exposes the authenticated summary.

The new frame-only HMAC journal persists original frames plus state commitments and independently recomputes the full prefix during recovery. It uses a separate domain and a private directory. Use an independent retained exact journal head, pinned module hash, private local filesystem and cooperating writers. The single publication point is a no-overwrite hard link after file synchronization, with directory synchronization before acknowledgment. Pending successors require explicit recovery and adoption of the resulting head; no automatic recovery of the newest disk state. 16 records at most 24576 bytes each, 64 scanned directory entries. These are limits on records and inventory, not a total filesystem quota.

At full capacity: 262144 bytes of committed counter-array payload, at most 524288 bytes of old and staged counter-array payload logically live during an append, and up to 262656 bytes of canonical hashing scratch, in addition to the 262144-byte projector memory. These are explicit data-structure budgets, not measured heap/RSS or GC bounds; exclude frame decode arrays, runtime overhead, cryptographic copies, and returned voxel rows.

This is not a replacement for R39/R46, does not preserve their object ABI, and does not implement their durable chunk checkpoints, exposed faces, coarse graph levels, compaction or fenced authority. No automatic migration or switch. No real sensor data, physical power-loss, browser, distributed or production qualification. Production HOLD.

R48B: `exportCheckpoint(head)` performs full verified replay and returns `{head,state,bytes}`. Store the binary bytes separately if desired; `recoverCheckpoint(bytes,head)` authenticates the exact journal and reconstructs the committed summary without projecting historical frames. TURLCP01 uses an 84-byte header and 2052 bytes per resident chunk, max 262740 bytes. The journal ABI is unchanged. The returned state is summary-only, not a writable restored world. Use full replay for independent projection verification. Caller is responsible for durable checkpoint storage; no automatic publication or fence integration. Run `node --test --test-concurrency=1 web/depth-large/test.mjs web/depth-large/checkpoint.test.mjs`. See ../../evidence/R48B-QUALIFICATION.md.
