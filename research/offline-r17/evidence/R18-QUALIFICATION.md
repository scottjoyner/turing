# R18 mixed precision — qualification receipt
Base commit: 69ad0af29cac9ad43ed4666adabc840728db0899. Date 2026-12-25.
Hypothesis: keep token/position embeddings and vocabulary projection in FP32 to reduce quantization drift while retaining INT8 storage for both transformer layers. No change to R17 or its gate. 
Calibration: original sine weights seeds 1–12, 32 positions each. Sweep below is independent JS reference vs dequantized reference; select mask 33 for high token agreement (379/384), <0.12 max deviation and smaller footprint than full FP32. Holdouts were not used in selection: sine seeds 101–112 and xorshift uniform weights seeds 201–212. Both use fixed forced-token prefixes. This is synthetic numerical qualification, not language-model accuracy.
Calibration sweep (mask, maximum deviation, greedy matches /384):
0 0.15306891990286667 371
1 0.04874701744727 370
32 0.1526445280227639 373
33 0.04756489945745837 379
3 0.032969850765073305 373
5 0.0394878364369719 373
9 0.04404343200658234 369
17 0.04474216557646976 369
7 0.014133986948320243 375
25 0.045617912880363265 370
31 0.004913868352380835 376
63 0 384
Actual locally compiled WASM candidate vs independent full-prefix oracle:
set | comparisons | max implementation error | max deviation vs FP32 | greedy agreement vs FP32
calibration | 6144 | 0.00003388926287714589 | 0.047598788720335516 | 379/384
holdout-sine | 6144 | 0.000009949834337635854 | 0.03354653106552408 | 379/384
holdout-random | 6144 | 0.0000023236336111343014 | 0.015749946517251034 | 381/384
Candidate: 4/4 tests PASS, exit 0. All 1152 greedy decisions match dequantized oracle. 1139/1152 match original FP32 reference. 18432 logits checked. Strict max deviation <0.12 on each set PASS; implementation error <0.0002 PASS. Malformed checkpoint, digest, reserved bytes, NaN, invalid signed weight, incomplete transaction and context bound tests PASS. 128 KiB fixed memory.
Checkpoint: 3232 bytes (32 header, 512 FP32 weights, 32 FP32 scales, 1024 INT8 weights); original FP32 6176 bytes, R17 1760 bytes. 47.67% reduction vs FP32, 83.64% larger than R17. Transformer matrix projections still perform 1152 multiply-accumulates per token (1024 quantized-layer and 128 FP32 output), plus attention O(context); no measured speedup or throughput claim. 
R17 reference rerun (R9 dependency archive + verified original overlay): 4/4 tests pass, exit 0. R17 strict quality rerun exit 1, max deviation 0.15306122308952896, greedy matches 371/384; deliberately unchanged. New candidate tests independent of fleet. GitHub CI separate; not yet observed at this receipt. 
Source Git blob hashes of locally tested files:
0de8c7ba96c36a4a7d144f48f6df1d4e56844710 model.c
a64d7b2a0a8e8278196d98369817bb9e5809601c weights.mjs
e0b3a9b95d4988dd2f2b79feedbe451d41f4724a test.mjs
9b779353e3828e3893c0855dc292625e43b2c888 build.sh
Production HOLD: no pretrained model, browser, cross-host, full fleet regression, NAS or R15/R16 reconciliation. Candidate quality is synthetic-only. Next: strengthen holdout with autoregressive rollout and scale stress before tokenizer work.
