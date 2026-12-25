# R22 — bounded UTF-8 tokenizer and manifest-bound text inference

Base commit d02ff2e902c685cc96da5892286aea0069242f40. R21 local results were preserved in the prior commit: 8/8 tests, 24/24 independent fresh FP32 trajectories, 7/8 historical stress trajectories. This slice reuses unchanged adaptive model and session.

## Actual local qualification
Node v22.16.0; clang 17.0.0; wasm-ld. Verified R21 session and test blob IDs caad614850c9649f77a50d0ff7cb539788a7536a and 8ebac1db03369e3697a5c7436b84e4878d5d22ed; R20 model and loader blobs fc0b37fed2d010b40dd94d63404d4cd6943edbef and 5e14460d309262c719d0118a614d6baf84b02328.

Reproduce from research/offline-r17:
    sh web/tokenizer/build.sh
    sh web/transformer-adaptive/build.sh
    node --test web/tokenizer/test.mjs web/transformer-adaptive/test.mjs web/transformer-adaptive/session.test.mjs

Initial tokenizer suite: 3/4, exit 1; the test accidentally passed the tokenizer module digest to the direct model oracle. Corrected the test to pass the model digest. No validation weakened. Final combined suite: 12/12 PASS, exit 0, including 4 new tokenizer tests and all 8 R20/R21 tests. Raw metric records:
{"suite":"oracle","pass":1024,"rejected":0,"fixtures":1024}
{"suite":"text-session","input":[6,5,7,8],"generated":[14,1,5,14,1,4,13,4,5,5,4,13,15,5,5,13,13,4,13,14,4,14,1,5,13,13,15,4,13],"comparisons":464,"consumed":32,"manifestHash":"91015d1b232c2e6d767fefdaf805c82dee0047ef3681c46bd203120bc6d43647"}
{"label":"fresh-holdout","positions":732,"comparisons":11712,"max":0.00003630161482059968,"delta":0.015676939067346393,"oracle":732,"same":732,"free":732,"exact":24,"sequences":24,"ties":0}
{"label":"historical-stress","positions":256,"comparisons":4096,"max":0.00004488470310759496,"delta":0.0028537174339291482,"oracle":256,"same":231,"free":226,"exact":7,"sequences":8,"ties":0}
{"label":"calibration","comparisons":9216,"total":576,"max":0.00003284472912157277,"delta":0.06390978108008472,"agree":565,"greedy":576,"ties":0,"quality":"PASS"}
{"label":"independent-holdout","comparisons":8192,"total":512,"max":0.00008961810046903551,"delta":0.0121520774708615,"agree":511,"greedy":512,"ties":0,"quality":"PASS"}
{"label":"r19-stress-replay","comparisons":4096,"total":256,"max":0.00004488470310759496,"delta":0.0028537174339291482,"agree":231,"greedy":256,"ties":0,"quality":"PASS"}

New tokenizer binary 3142 bytes SHA-256 a2cbe73505e1efa349a3fbb0dc90b13fa053fa1bf0f3ebac693290a4ac933f68; adaptive binary SHA-256 6c2dd461d435fe766ca616b3870f2d1f27f48ff67fa761d45d8f661bee90ce3a. Combined fixed linear memory 384 KiB (256 tokenizer + 128 model), excluding host memory. New source Git blob IDs:
9b82a9b55373d10660601d22b86cf925048d26ba tokenizer.c
322923e89acfad1eaf2c3b36e8b45b83b9860bc6 build.sh
ba9a8fb565a621f7ead6df0db6cbaf4d1429a9d9 tokenizer.mjs
abc743f225d395c38e174b8836580378529b0473 text-session.mjs
358d832c222ec0335f539fc60c9653ca1fcfc338 test.mjs

## Scope
WASM trie longest-match encoding and decoding, up to 256 tokens, 32 UTF-8 bytes per token, 4096 input/output bytes, transactional double-bank vocabulary admission, strict UTF-8, no normalization, duplicate rejection, unknown-token failure, fixed memory. Tests include 1024 independent string-oracle comparisons and round trips, maximum vocabulary/length, exact UTF-8 including emoji, BOM and NUL, malformed input/duplicate/trailing records, failed transaction retaining prior vocabulary, digest and shared-buffer checks, deterministic text inference with all 464 logits equal to direct adaptive execution, reordering/size mismatch/canonical manifest/mutation refusals. Greedy segmentation does not backtrack (explicit tested rejection even when another segmentation exists). Vocabulary supports only declared complete UTF-8 token strings; not general byte-BPE or SentencePiece. Fixture has 16 tokens because the synthetic decoder has 16 vocabulary entries. Text outputs are synthetic and not evidence of language competence.

Canonical digest-bound manifest ties tokenizer WASM, vocabulary bytes, decoder WASM, checkpoint and fixed context/vocabulary. Trusted expected manifest digest must originate externally; not signature/attestation, not proof that weights were trained for those vocabulary meanings. Host-side JS validates binary objects and marshals memory; no external module imports; no arbitrary WASM sandbox. Browser runtime, pretrained model, distributed and NAS qualification remain outstanding. R20/R21 baseline gate thresholds unchanged. Historical R17/R19 strict gates preserved in workflow, not executed locally in this slice.

## CI policy
Local-first development per Scott. This batch uses [skip ci] and removes automatic push/pull_request triggers from the dedicated research workflow, retaining workflow_dispatch and all qualification jobs. No deliberate hosted run requested. Previously triggered R21 runs are distinct. No iOS workflow or main changes. Production HOLD. Next: a genuinely trained small synthetic model with train/holdout separation, compatible token semantics, followed by pretrained model compatibility.
