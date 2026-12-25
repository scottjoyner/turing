# R19 — bounded generation session and rollout/stress qualification

Base commit: c99cf86f2c18df8f526e988b3d1c398cba6b6319. R18 GitHub Actions run 51804575205: mixed-precision and reference PASS, R17 original strict quality FAIL; repository CI run 51804575156 PASS.

New session: bounded module and checkpoint snapshots, expected SHA-256 verification for both binaries, zero module imports, initial memory check, private decoder exports, integer vocabulary and context admission, bounded greedy generation, reset in finally, deterministic independent calls. The caller must supply trusted expected hashes; this is not a sandbox for arbitrary WASM, a signature system, a streaming cache or a proof of memory erasure. R18 numerical kernel unchanged. Prompt budget counts input tokens plus generated tokens fed back, not the final predicted token.

Local build from R18 source matching Git blobs 0de8c7ba96c36a4a7d144f48f6df1d4e56844710 (model.c), a64d7b2a0a8e8278196d98369817bb9e5809601c (weights), 6dd6d824f3d7f832cad10b50c207fda9f5b74b24 (oracle), 0e9b68e79782ff9add0e862b42a21de7cdfac013 (INT8 loader), 9b779353e3828e3893c0855dc292625e43b2c888 (build). Local module 6974 bytes SHA-256 fb94fd0426754e1a8142113fffbb50c3cbaee6217ba3bcdadf5057c6a5edfab8. New locally tested Git blob hashes: session.mjs 955009903b1dc3fef62d7f533924bb29555116a0; rollout.test.mjs 00cbfc2f0e04da04d8b3034a61228b7ff71d292b.

## Executed tests
Normal reference command: node --test web/transformer-mixed/rollout.test.mjs — exit 0, 3/3.
Strict stress command: TURING_REQUIRE_STRESS_PARITY=1 node --test web/transformer-mixed/rollout.test.mjs — exit 1, 2/3; assertion stress FP32 deviation 1.7768012574044239.
Both commands require sh web/transformer-mixed/build.sh first.

Independent random holdout seeds 301–324, scale 0.25, variable prompt length 1–4, each fills 32 consumed positions. Free-running generation feeds back the model's own predicted tokens. Compare logits to independent dequantized and original FP32 oracles on the same prefix; separately compare independently generated FP32 trajectory.
{"suite":"rollout","comparisons":11712,"max":0.0000025076352128117207,"delta":0.015154596802426812,"same":730,"free":718,"positions":732,"exactSequences":22,"sequences":24}
All 732 dequantized greedy decisions exact. 730/732 original FP32 same-prefix, 718/732 free-running agreement; 22/24 entire trajectories match. All deterministic repeats exact. Gate max deviation <0.12 passes.

Eight stress fixtures: zeros, +2, alternating ±2, random scale 0.5, 1, 2, 2, 1e-38. All finite; implementation error <0.0002. First strict greedy oracle attempt failed (0 vs 15); stress-only test now counts mismatches and independently checks that the selected reference score is within twice the measured per-step implementation error of the reference maximum. No such allowance in normal holdout or existing R18/R17 tests.
{"suite":"stress","comparisons":4096,"max":0.000028691543695336108,"delta":1.7768012574044239,"same":231,"free":226,"ties":25,"positions":256,"quality":"FAIL"}
25 stress greedy differences vs dequantized oracle satisfy that near-tie bound. Exact stress argmax parity and original FP32 stress quality are NOT qualified. Keep strict stress gate red; no threshold reduction. Session tests cover invalid budgets/tokens, sparse arrays, ignored custom iterators, oversize module, short checkpoint, digest mutations, missing expected digest, checkpoint snapshot during pending load, repeat after invalid inputs, result mutation isolation.

Production HOLD: synthetic-only fixtures; no pretrained model/tokenizer, browser or remote execution validation. No Fleet Commander, NAS writes, deployment, or main modification. Next: analyze per-region/block quantization sensitivity at stress scales, preserve R18 mask and R19 failures as baselines, test adaptive allocation on disjoint holdout and measure size. New GitHub CI pending at receipt creation.
