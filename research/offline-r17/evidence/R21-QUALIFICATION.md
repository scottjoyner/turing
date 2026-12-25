# R21 — bounded adaptive inference session and independent trajectories

Base commit: 63df3440d87180e9b28bfa09cfab41b5c6d33a11. R20 GitHub Actions run 51813288192: adaptive-precision, mixed-precision, rollout and reference PASS; historical R17 fp32-quality and R19 stress-quality FAIL as expected, repository CI 51813288189 PASS. No historical gate removed.

Hypothesis: reuse the adaptive packed decoder via an isolated session API and compare independent free-running FP32 reference trajectories rather than just logits on candidate prefixes. No changes to R20 model, policy or thresholds.

Reproduction from research/offline-r17:
    sh web/transformer-adaptive/build.sh
    node --test web/transformer-adaptive/test.mjs web/transformer-adaptive/session.test.mjs

Local execution: exit 0, 8/8 tests (4 existing R20 and 4 new R21). All six R20 source blobs and two INT8 dependency blobs checked against recorded Git hashes before execution. Rebuilt module 6693 bytes, SHA-256 6c2dd461d435fe766ca616b3870f2d1f27f48ff67fa761d45d8f661bee90ce3a (matches R20). New source Git blobs: session.mjs caad614850c9649f77a50d0ff7cb539788a7536a; session.test.mjs 8ebac1db03369e3697a5c7436b84e4878d5d22ed.

Actual local metrics:
{"label":"fresh-holdout","positions":732,"comparisons":11712,"max":0.00003630161482059968,"delta":0.015676939067346393,"oracle":732,"same":732,"free":732,"exact":24,"sequences":24,"ties":0,"divergence":[null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null]}
{"label":"historical-stress","positions":256,"comparisons":4096,"max":0.00004488470310759496,"delta":0.0028537174339291482,"oracle":256,"same":231,"free":226,"exact":7,"sequences":8,"ties":0,"divergence":[null,null,null,null,null,null,null,0]}

Fresh holdout seeds 801–824, scales .25/.5/1/2, prompts length 1–4, fill 32 consumed positions. Historical stress fixtures unchanged, initial token 3. Both sets compare dequantized oracle and unquantized FP32 reference on the candidate prefix, and separately independent FP32 greedy trajectories. All 988 dequantized oracle decisions exact; 15,808 logits checked; both sets meet unchanged implementation tolerance <.0002 and FP32 same-prefix maximum deviation <.12. All 24 fresh trajectories exact; historical stress 7/8 exact, 226/256 free-running decisions match. The divergent fixture is random seed 405 at scale 1e-38, first predicted token. Not exact original-model trajectory parity across all admitted weights.

R20 rerun:
{"label":"calibration","comparisons":9216,"total":576,"max":0.00003284472912157277,"delta":0.06390978108008472,"agree":565,"greedy":576,"ties":0,"blocks8":448,"blocks16":416,"meanBytes":2691.5555555555557,"minBytes":2464,"maxBytes":3488,"quality":"PASS"}
{"label":"independent-holdout","comparisons":8192,"total":512,"max":0.00008961810046903551,"delta":0.0121520774708615,"agree":511,"greedy":512,"ties":0,"blocks8":128,"blocks16":640,"meanBytes":3232,"minBytes":2464,"maxBytes":3488,"quality":"PASS"}
{"label":"r19-stress-replay","comparisons":4096,"total":256,"max":0.00004488470310759496,"delta":0.0028537174339291482,"agree":231,"greedy":256,"ties":0,"blocks8":192,"blocks16":192,"meanBytes":2720,"minBytes":1952,"maxBytes":3488,"quality":"PASS"}

API: check binary size and trusted expected digests, reject shared buffers, snapshot module and checkpoint before awaiting, no WASM imports, required export/memory/shape checks, packed size binding, private instance, integer prompt IDs and context bound, finite logits and earliest argmax at each step, consumed position check, reset on completion/error. Tests cover two independent sessions with different checkpoints, mutation of caller buffers during admission, corrupt module/checkpoint, structurally invalid checkpoint with matching digest, import and ABI refusals, missing hash, oversized module, short checkpoint, shared buffer, malformed prompt, sparse array, custom iterator ignored, full context, deterministic replay and mutation of returned results. No raw WASM exports are exposed. Caller must supply trusted expected digests: no arbitrary WASM sandbox, no cryptographic signature or attestation, no guarantee of erasing backing memory or limiting CPU for a malicious trusted module. Session layer JS; numerical kernel WASM.

Production HOLD: synthetic weights only, no tokenizer or pretrained model, no browser or cross-host test in this slice, no NAS reconciliation. New GitHub CI pending. R22 should implement a bounded tokenizer with explicit model vocabulary binding; retain stress divergence as a tracked limitation.
