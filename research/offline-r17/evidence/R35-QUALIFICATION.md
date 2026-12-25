# R35 — incremental ABI journal qualification

Base c1da79d0063f52d7d993d72460c2e66bde67f81f. Hypothesis: R34's widened counters can be durably reconstructed through authenticated frame publication, without accepting the legacy journal ABI.

Local Node 22.16.0, clang 17.0.0; six retrieved dependency sources independently matched their Git blob identities (format, chain, incremental series, fusion C, tokenizer, weights). Built R34 WASM SHA-256 7db68bb38276445eac2591c4190b55ff0fb02304352945e6ae777bddae93e9c8, exact match to R34 evidence.

Candidate suite: 6/6 pass, exit 0, 6121.707645 ms. Sixteen 64x64 frames persisted and recovered with 65,536 observations in one voxel. Three real SIGKILL cases, cooperating-writer conflict, authenticated synthetic legacy-domain refusal, tamper, wrong head/stream, truncation, symlink, digest, mutation and ABI refusal covered. Raw output R35-TESTS.txt.

Locally tested candidate Git blob identities:
- crash.mjs 5fc15defd92cfc6c41f51222a17e99eb1183502a
- fixture.mjs 8e215fefd0605c1ed11a6184c58ab32bcf40bd80
- journal.mjs 0fb6bacfcebc4c15ba3d93eff9a14ae7c474803c
- test.mjs 08060b049800645fd294b1b762b8382021c9cedf

Partial isolated checkout only; full qualify.sh and quality suite not executed, historical 45/45 regression and strict INT8 failure remain historical, not requalified. No automatic migration, full old-journal runtime compatibility test, independent external head persistence, power-loss, browser, actual footage, distributed execution or NAS verification. Production HOLD. No Actions dispatch or Fleet Commander.
