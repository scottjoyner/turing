# R36 — authenticated legacy-to-incremental migration

From research/offline-r17:

    sh web/poc013/build.sh
    sh web/depth-incremental/build.sh
    node --test web/depth-migration/test.mjs web/depth-journal-incremental/test.mjs

Use prepareMigration({source,target,sourceHead}) with separate trusted private POSIX directories, distinct stream names, pinned legacy and incremental WASM binaries and externally held HMAC keys. The source head must be an exact authenticated nonempty prefix with no unadopted tail. All source frames are read into a bounded in-memory snapshot, authenticated and replayed in both ABIs, checking exact geometry at every prefix before any destination publication.

Call advance(genesis()) for a fresh target and persist each returned head externally before the next advance. For restart, reconstruct the plan from the same source head and use the last trusted target head. If one successor was published before the head was persisted, inspect(head,{allowPending:true}) verifies it against the source-derived prefix; adopt that head explicitly outside the journal. Never infer a trusted head from an unverified directory. A valid but unrelated target prefix is refused. A completed migration can be inspected idempotently, and the incremental journal can subsequently accept new frames subject to its own capacity.

No in-place migration or deletion. Caller must prevent directory replacement and coordinate exclusive maintenance; source is an authenticated snapshot at preparation, not a live replication feed. Migration is per-frame durable, not whole-world atomic. External head persistence, power-loss tests, live sensor input and full regression remain pending. Production HOLD.
