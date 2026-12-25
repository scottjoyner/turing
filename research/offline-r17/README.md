# Turing R17 — GitHub-first offline inference research

This isolated source snapshot is based on the R9 reference dependencies plus the R17 INT8 transformer overlay. It is NOT the latest R15 NAS archive or R16 fleet tree. Do not replace those with this checkout. The existing Rust engine is untouched.

## Qualification
- Local R17 implementation: PASS (prior measured 6,144 numerical comparisons, 384 greedy decisions, 28/28 Node tests across the full local R9 + R17 candidate).
- Original FP32 parity: FAIL (maximum logit deviation 0.15306122308952896 vs threshold 0.12; 371/384 matching greedy decisions).
- This Git snapshot contains the six R17 implementation/test/build files and 15 R9 runtime dependencies needed to rebuild and execute the inference and synthetic spatial end-to-end test. Generated binaries are deliberately rebuilt rather than checked in.
- Original R17 overlay ZIP SHA-256: 480dccae74c4a1834bb6bc8c57eaaaaac5e6e138e3e3ff246d51001c14ab8a44.
- Portable INT8 checkpoint SHA-256: 73bf4cf85c972d2e3de7a596a0c1762957eb3ae539e44e32397525a583f0b088.
- Known output: matrix [19,22,43,50], 12 triangles, 370 pixel writes; frame SHA-256 f0d7185f6f123fba661d3fe5af64319a2abaceeb14ad62c0a9405e4d9f065e5d.
- Two layers, two attention heads, width 8, context 32, vocabulary 16. Weight-only INT8 (1,536 weights, 48 FP32 block scales, 1,760-byte checkpoint). Synthetic weights; not a pretrained model. Memory fixed at 128 KiB.

## Reproduce without Fleet Commander
From this directory, use Node 22 and WASM-capable clang + wasm-ld. No npm dependencies, external model download, fleet endpoint or credentials are required.

    sh qualify.sh
    sh qualify.sh quality

The second command must fail until the original FP32 quality gate is met. Do not weaken the threshold, omit the failing test, or declare production readiness. A successful standard run only qualifies the isolated reference pipeline.

## Next bounded slice
Read AGENTS.md. Compare mixed-precision policies on a declared calibration set and a disjoint holdout set, report checkpoint bytes, max logit deviation, greedy agreement and arithmetic costs. Retain original R17 as baseline. Preserve all failing candidates and select only on declared gates. GitHub Actions can run validation; it does not autonomously write code by itself.

## Integration hold
R15 recovery/anchor code and R16 fleet evidence are not in this snapshot. Fleet Commander was unavailable. NAS and knowledge repository synchronization, full fleet regression, browser and actual cross-host qualification are pending. No live endpoint or deployment is authorized by this snapshot.
