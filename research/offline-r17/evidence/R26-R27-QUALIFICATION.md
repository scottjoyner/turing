# R26–R27: wider transformer, period-three learning and adaptive WASM qualification

Base 17682866a48251a26d8797f617f31fca8edc04dd. Local VM only. Actual CPU training and WASM qualification both exit 0. PyTorch 2.10.0+cpu, one thread, deterministic algorithms, seed 26, 1,000 AdamW steps, batch 48, lr .006, gradient clipping 1, parameter clamp [-2,2]. R25 remains unchanged. No Fleet Commander, NAS writes, or hosted workflow dispatch.

Architecture: 6,144 parameters (4x R23), 32 symbols, width 16, four heads, two layers, FF width 32, 64 context. Original 1,536-parameter model is preserved. Train task uses ABCABC sequences of 65 symbols per sequence, 64 input positions, 62 scored predictions after three prompt symbols. All 29,760 ordered distinct triples partitioned by unordered triple families using (a*31+b*17+c*13)%10 on sorted indices; 23,916 train, 2,940 validation, 2,904 test. Every permutation of a held-out family excluded from training. All symbols remain shared, and task can be solved by a simple periodic copying rule, not evidence of general language understanding.

Actual teacher-forced metrics: initial validation sample 1,066/23,808 (4.48%), final same sample 23,808/23,808. Final training 1,482,792/1,482,792; validation 182,280/182,280; test 180,048/180,048. Test cross-entropy 0.0025950059047076244. Training progression in training.log.

WASM: new TURINGW1 header/ABI, packed INT8/INT16 weights, previous policy 1 unchanged, fixed 128 KiB linear memory. Original FP32 24,576 bytes; packed checkpoint 13,792 bytes (2 INT8 + 190 INT16 blocks), 43.88% smaller. Independent full-sequence FP64 oracle with exact exp and no KV cache. 128 uniformly indexed samples per split; 384/384 complete free-generation trajectories; 23,808/23,808 greedy decisions match both reference models, 761,856 logits compared. Max implementation error 0.000004163812677759893 (<.0002); max original FP32 deviation .008690123762937763 (<.12); deterministic replay. 32 counterfactual pairs hold the last two symbols fixed and change the earlier symbol, confirming context dependence for those cases. Text qualification: R22 tokenizer with new 32-symbol vocabulary, manifest-bound wide decoder; 128 held-out prompts, 7,936/7,936 continuation tokens, direct decoder parity, combined 384 KiB linear memory. Tampered digest, malformed block, vocabulary permutation, incompatible ABI, unknown symbol, out-of-budget generation and caller mutation during admission tested. See qualification.json and qualification.log.

Exact local artifact SHA-256:
weights.f32 0cb271528fc585437df6fe2355d44e9c1e0427b01f4d5576c55c30a97e713e2f
checkpoint.bin d14564b7eb3252a96c81e14cce8e9bd25c9d5d3674559c2cabc52005fbbeea76
model.wasm 096c58c1e75866fc64b02811c7324df9256717d70e3df60c4bfb4d691da7856b
vocabulary.bin 811266fa9381ca4c911a5194cc5804decd6f1a9427b9ebb10c4445d4e9210d4a
manifest.json cf9716e616eb7bd35063bfc195b34f223d322b1e5a18e99b5ab689f18510f40f
tokenizer.wasm a2cbe73505e1efa349a3fbb0dc90b13fa053fa1bf0f3ebac693290a4ac933f68

All eight source files and four raw evidence files are committed with matching local Git blob hashes. Binary checkpoint and original FP32 weights are packaged in a separate local archive, not uploaded to GitHub; reproduction instructions and digests preserved. Existing R17/R19 quality gates unchanged; historical suites were not rerun in this batch. Browser policy blocker unchanged. No throughput, pretrained natural language, fleet/distributed or NAS qualification. Production HOLD. Next: more varied nonperiodic context tasks, configurable model architecture and compact packaging; integrate with spatial graph and media work. Continue local-first, no Actions until explicitly requested.
