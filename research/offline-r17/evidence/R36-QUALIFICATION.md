# R36 — authenticated journal migration

Base f66bc7e9c056a3bd635b765b130105023cfcb738. Hypothesis: exact authenticated legacy prefixes can migrate to the incremental ABI without changing source bytes or admitting unrelated target prefixes.

Local Node v22.16.0 and clang 17.0.0. Legacy journal, series and fusion source Git blobs matched 280f8480d363553c72c190cff2f6623c611eb161, 1295079657bbe6810a31f12ab67f06cd94f8473b and 83758c53fbff020a931c9fa3a8b85bd1e5e34c1b. Rebuilt legacy WASM SHA-256 bf6f438477d7ec859a22bc0a9ce6cbb4dcbd3241924435498eb8f4c0690c1c5f. Incremental WASM SHA-256 7db68bb38276445eac2591c4190b55ff0fb02304352945e6ae777bddae93e9c8. All four existing R35 source blobs matched their published identities.

Executed five new R36 tests and six R35 tests: 11/11 pass, exit 0, 10254.435634 ms. Five-frame migration retained 80 observations, exact geometry and byte-identical source files. Reopened migration plan resumes from an externally retained head. Tests reject source tamper, wrong source head, unadopted source tail, same-directory/stream alias and unrelated valid destination prefix. Pending successor inspection requires explicit adoption. Stress migration preserves 61,440 legacy observations across 15 frames and subsequent incremental append and recovery retain 65,536 observations across 16 frames. Existing R35 test rerun includes three actual SIGKILL boundaries, not a new migration-specific process-crash test.

Locally tested candidate Git blobs: migrate.mjs 3b746ff8c7a138c457af39187e0e3be03d03c735; test.mjs 56a311036d79b737b7e7cd8d9b5ba71605937ff6. Raw test log blob 8d578266581ecf14632081a07d6069641a8623e2.

Isolated partial checkout only. Full qualify.sh and quality suite not executed. Historical strict INT8 failure unchanged, historical cumulative 45/45 not rerun. External trusted-head store, atomic whole-migration publication, power-loss qualification, actual footage, browser, distributed execution and NAS verification outstanding. No deployment, no Fleet Commander, no Actions dispatch. Production HOLD.
