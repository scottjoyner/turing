# R51D — larger-world catalog generation authority

Run from research/offline-r17 on Linux with Node 22, util-linux flock and the existing WASM projector:

    node --test --test-concurrency=1 web/depth-large-catalog-authority/test.mjs

openLargeCatalogAuthority({catalog,control,minimumGeneration,initialize:true}) provisions an already published R51C catalog in a separate private control directory. Use independently retained exact catalog and generation tokens. This is a distinct control domain from R51A/B. Keep the layout fixed. Stage separate successor catalog, journal and checkpoint directories; retain all prior frame envelopes and publish exact successor checkpoints and catalog. handoff(destination) verifies complete snapshots and exact prior frame prefixes, syncs admitted destination files and directories and publishes one authenticated generation receipt. Explicitly reopen the successor. Retired handles refuse operations. summarize() verifies all partitions; query() retains selective R51C behavior.

No live cross-partition writes or distributed lock. Only the selected checkpoint and admitted frame set participate in the durability protocol. Keep source and destination quiescent and protected. See ../../evidence/R51D-QUALIFICATION.md. Production HOLD.
