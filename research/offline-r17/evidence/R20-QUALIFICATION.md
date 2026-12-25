# R20 — packed adaptive INT8/INT16 precision
Base: 0264caa2e1eea0ea961caf55b3dabe63862ff01b. R19 run 51807533217 completed: reference, mixed-precision and rollout PASS; original R17 quality and R19 stress quality FAIL. Repository CI 51807533172 PASS. All historical gates remain unchanged.

Hypothesis: allocate precision per 32-weight block by absolute reconstruction error instead of fixing FP32/INT8 regions. Use packed signed 8/16-bit weights and FP32 scales/arithmetic. Embeddings and output receive a tighter INT8 error budget than internal layers. No expanded FP32 weight array in WASM. Two worst-case fixed 3072-byte buffers for staging and active packed bytes; module memory still 128 KiB, so no claim of reduced allocated linear memory. No throughput claim.

Calibration: 18 fixtures (original sine 1–12 plus random seeds 601–606 at scales .25–2), 576 forced-token positions. Six policy sweep using independent FP64 full-prefix oracle. Select minimum mean serialized bytes with max FP32-reference logit deviation <0.12 and >=98% greedy agreement; ties choose lower index. Policy 1 selected before holdout:
| policy | sensitive / internal INT8 error budget | max deviation | greedy /576 | mean bytes |
|---|---|---:|---:|---:|
| 0 | .00025 / .0005 | .003458451438014709 | 576 | 3488 |
| 1 | .00025 / .001 | .0639115339498449 | 565 | 2691.5555555555557 |
| 2 | .0005 / .001 | .0639115339498449 | 565 | 2691.5555555555557 |
| 3 | .001 / .001 | .14675511489077903 | 557 | 2293.3333333333335 |
| 4 | .001 / .002 | .14675511489077903 | 557 | 2236.4444444444443 |
| 5 | .002 / .002 | .14675511489077903 | 557 | 2208 |

Actual local compiled WASM test (Node v22.16.0, exit 0, 4/4 tests). First test attempt failed because Math.round can produce negative zero while signed-integer serialization produces zero. Canonicalized quantized integer zero, reran full sweep and all tests; no threshold change. Final measurements:
{"label":"calibration","comparisons":9216,"total":576,"max":0.00003284472912157277,"delta":0.06390978108008472,"agree":565,"greedy":576,"ties":0,"blocks8":448,"blocks16":416,"meanBytes":2691.5555555555557,"minBytes":2464,"maxBytes":3488,"quality":"PASS"}
{"label":"independent-holdout","comparisons":8192,"total":512,"max":0.00008961810046903551,"delta":0.0121520774708615,"agree":511,"greedy":512,"ties":0,"blocks8":128,"blocks16":640,"meanBytes":3232,"minBytes":2464,"maxBytes":3488,"quality":"PASS"}
{"label":"r19-stress-replay","comparisons":4096,"total":256,"max":0.00004488470310759496,"delta":0.0028537174339291482,"agree":231,"greedy":256,"ties":0,"blocks8":192,"blocks16":192,"meanBytes":2720,"minBytes":1952,"maxBytes":3488,"quality":"PASS"}

Independent holdout: seeds 701–716, scales .25, .5, 1, 2, model's own generated tokens. R19 stress fixture replay: same eight weight arrays and starting token 3, candidate's own generated tokens. Comparisons to original FP32 reference on the candidate prefix, not independent FP32 trajectory agreement. Old R19 stress delta 1.7768012574044239 versus R20 .0028537174339291482; trajectories may differ, not identical-prefix cross-model benchmarking. R20 same-prefix FP32 agreement on stress 231/256, unchanged aggregate versus R19, despite better logit error. All 1,344 decisions match dequantized oracle exactly, 21,504 logit comparisons, deterministic token/logit replay, fixed memory, invalid input/digest/format/block/scale/sentinel/truncation/trailing-byte checks, atomic staged model admission and copy-before-await snapshot all pass. All three max deviation gates <.12 and implementation tolerance <.0002 pass. Holdout checkpoint size mean 3232 B; range 2464–3488 B; overall observed min 1952 B and max 3488 B. FP32 format 6176 B. R18 fixed mixed size 3232 B. Not an unconditional size improvement over R18. Precision policy is empirical, not a formal output-error guarantee for arbitrary models. Synthetic only.

Local model.wasm 6693 bytes SHA-256 6c2dd461d435fe766ca616b3870f2d1f27f48ff67fa761d45d8f661bee90ce3a. Local tested source Git blobs:
9b779353e3828e3893c0855dc292625e43b2c888 build.sh
1064a1d86c07feb375417abae269781010149da8 fixtures.mjs
fc0b37fed2d010b40dd94d63404d4cd6943edbef model.c
3dfce0ed0c90b25669098e6d790481a0d90d01c0 sweep.mjs
b3696b6b227baa7d00b7b206720416ae70f37bff test.mjs
5e14460d309262c719d0118a614d6baf84b02328 weights.mjs
Oracle blob 6dd6d824f3d7f832cad10b50c207fda9f5b74b24.

Production HOLD: no pretrained inference, browser, R19 session integration, fleet or NAS reconciliation. New CI pending at receipt creation. Next: add adaptive session admission and independent FP32 trajectory comparisons, then portable tokenizer and legally licensed small model.
