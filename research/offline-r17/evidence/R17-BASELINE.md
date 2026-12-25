# Prior local qualification evidence (not GitHub CI)

R17 overlay SHA-256 480dccae74c4a1834bb6bc8c57eaaaaac5e6e138e3e3ff246d51001c14ab8a44. All 12 original overlay manifest entries were reverified before transfer.

Actual original run:
- 8 C-to-WASM rebuilds; 28/28 Node tests (full R9 + R17 local candidate).
- 6144 comparisons; 384 greedy decisions vs dequantized oracle; max error 0.00001935030359145884.
- Original FP32 comparison: max deviation 0.15306122308952896; 371/384 greedy agreement.
- Strict FP32 quality gate <0.12: FAILED, exit 1.
- Additional e2e: 256 logit comparisons, epoch-bound graph worker [19,22,43,50], 12 triangles, 370 pixel writes, authenticated receipt tamper refusal.
- Not browser, Rust, fleet, or actual footage qualification.

The narrower Git snapshot rebuilds only five modules required by the two R17 test files; expected four Node test results. It is not a complete R9–R17 archive. The original evidence is preserved here as measured summary, not a fresh run.
