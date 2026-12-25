# R35 — incremental WASM authenticated journal

From research/offline-r17 (Node 22, clang 17, wasm-ld):

    sh web/depth-incremental/build.sh
    node --test web/depth-journal-incremental/test.mjs

Uses the R34 incremental ABI, TURDEP01, the 16-frame limit and a distinct authenticated journal payload domain. The private POSIX directory, external trusted head and caller-held HMAC key have the same trust assumptions as R32–R33. Append authenticates and replays prior frames, validates a new frame, fsyncs a temporary record, publishes without overwrite via hard link, and fsyncs the directory. Recover accepts the exact trusted head, or explicitly returns at most one pending successor when allowPending is true. A nonempty legacy-domain journal is rejected, not upgraded in place. Use a different stream and directory for a future migration. The fixture key is public test data only.

No automatic migration, external head store, distributed consensus, power-loss qualification, or production activation. R34 projection is incremental within each WASM instance; this journal deliberately replays the prefix on each operation. The original journal is unchanged. See ../../evidence/R35-QUALIFICATION.md.
