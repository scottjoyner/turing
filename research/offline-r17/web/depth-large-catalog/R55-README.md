# R55 — persisted catalog and coherent current reduction

From research/offline-r17, use LLVM 17 and Node 22:
    sh web/depth-chunks/build.sh
    node --test --test-concurrency=2 $(find web/depth-large-catalog web/depth-large-fence web/depth-large-hybrid web/depth-large-prefix web/depth-large-store web/depth-catalog-authority -name '*test.mjs' | sort)

The persisted R52/R54 catalog format is unchanged. openCatalog authenticates the original exact catalog receipt and captures its independently authenticated partition snapshots. Optional reduce() is historical. New asynchronous reduceCurrent(region) derives a domain-separated R54 signed vector from the same authenticated manifest, retains the original catalog receipt in the result, and reports the derived vectorHead separately. The existing R54 all-partition lock protocol reauthenticates all exact heads and generations, including nonintersecting partitions, during reduction. It compares resulting state hashes with the captured catalog state. It refuses stale or retired partitions instead of selecting newer data. No partition update or catalog rewrite is performed.

Historical reductionBudget governs the historical snapshot engines only; current reduction uses the R54 bounded per-partition cache (at most eight engines of 1009236 bytes logical payload each), plus other runtime memory. No elapsed latency or total heap claim. Caller retains the catalog and partition tokens independently. Local cooperating Linux writers and protected private directories are required. The catalog receipt is authenticated at open; reduceCurrent does not reread the catalog file on every call. Not a cross-partition write transaction, catalog successor chain, distributed lock protocol, or physical power-loss certification. Production HOLD.
