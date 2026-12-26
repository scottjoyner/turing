# R43 — authenticated read-only cold checkpoint recovery

From research/offline-r17:

    sh web/depth-chunks/build.sh
    node --test --test-concurrency=1 web/depth-chunk-checkpoint/test.mjs

recoverCheckpoint({dir,key,stream,moduleHash,maxChunks,expectedHead,maxEntries}) reads the exact acknowledged R39 journal and all historically referenced chunk/index objects. It authenticates the HMAC chain against the external head, checks canonical object bytes/digests, frame calibration and sequence, cumulative observation counts and per-frame positive sample budgets, reconstructs six occupancy levels and cross-chunk geometry, and recomputes every committed world head. No WASM projection occurs on this path. Unique objects are read once per call. The unchanged R39 replay implementation remains the independent sensor-to-voxel computation audit and write path.

The trusted signer and prior admission computation are assumed honest. This path verifies authenticated committed state and internal consistency, not independent correctness of the original spatial projection. A malicious authorized signer could sign self-consistent false geometry. No pending-tail adoption, checkpoint append, warm cache seeding, authority integration or new on-disk format. Use a quiescent private local directory and externally retained exact head, not a head derived from unverified disk contents. Directory-name comparison is not a lock or snapshot. No writes, deletes or physical durability claim. Limits: 16 frames, 64 chunks, 512 voxels per chunk, 24 KiB per read, 4096 scanned directory entries. Host heap not measured. Production HOLD.
