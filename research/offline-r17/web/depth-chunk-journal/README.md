# R39 — authenticated cross-chunk persistence

From research/offline-r17 with Node 22 and WASM-capable clang:

    sh web/depth-chunks/build.sh
    node --test web/depth-chunk-journal/test.mjs

Create a new private local directory (0700), a caller-owned HMAC key, unique stream and pinned projector hash. Use createJournal({dir,key,stream,moduleBytes,moduleHash,maxChunks}) and retain the acknowledged journal head externally. Frame append first validates and reconstructs the existing world, stages immutable content-addressed chunk objects and an index, then publishes one authenticated frame record by a no-overwrite hard link after syncing objects and directory. The index binds all occupied chunks, not just changed chunks. Chunk records use canonical JSON arrays with global coordinates and observation counts; identical content shares the same object name. Recovery authenticates records and reconstructs the exact expected chunks from the original frames, then compares all referenced object bytes. A single unacknowledged successor requires explicit recover(head,{allowPending:true}) and trusted-head adoption by the caller; unreferenced staged objects are not committed state.

This is a new journal domain, not a migration of the earlier 32-cubed journal. Maximum 16 frames, 64 chunks, 32,768 resident voxels; 24 KiB per object/record. Full replay and geometry collection are intentionally conservative. Aborted or competing publications may leave orphan objects/temp files; no global storage quota or garbage collection yet. Private directory, cooperative writers and local fsync/hard-link semantics required. No power-loss, remote anchor, malicious filesystem writer or browser certification. The R37 anchor is not yet integrated. Test keys are public fixtures. Production HOLD.
