# R52C — experimental indexed binary query view

From research/offline-r17 with Node 22 and existing built projector:

    node --test --test-concurrency=1 web/depth-indexed-query/test.mjs
    node web/depth-indexed-query/benchmark.mjs

openIndexedView(config, checkpointBytes, exactHead) authenticates a private immutable checkpoint copy and builds a bounded direct chunk-ID index. query({min,max,limit,strategy}) supports auto, indexed and scan. Auto chooses based on region chunk volume versus resident count. Forced indexed probes are capped at 128; results capped at 4096 rows. The view is an exact-head snapshot; reopen for freshness. Metrics exclude initial authentication, copying and index construction. Additional explicit index payload at most 33024 bytes, not a total heap bound.

The benchmark uses deterministic synthetic planar worlds, independent replay parity and randomized warmed timing rounds. The indexed path did not meet the prior 10% gate versus the optimized scan at full capacity; no default promotion. See ../../evidence/R52C-QUALIFICATION.md. Production HOLD.
