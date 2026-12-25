# Offline engineering contract
Scope: research/offline-r17 and additive research siblings only. Use branch research/r17-fleet-independent or new research branches based on it. Do not overwrite the Rust engine, main, or newer fleet-only snapshots. No force pushes, secrets, external deployment, paid resources, private footage or fleet endpoint calls.

For every bounded iteration:
1. Read the current README and latest evidence; record base commit and exact hypothesis.
2. Keep the R17 INT8 baseline, oracle and strict FP32 gate intact. Create additive candidate(s); use deterministic fixtures and a separate holdout. Test malformed inputs, transactional loading, memory limits and deterministic replay.
3. Run sh qualify.sh and sh qualify.sh quality. Run candidate-specific tests and publish actual output/exit codes, sizes, max errors and token agreement. Never treat a missing or skipped test as a pass.
4. Commit code, test, reproduction instructions and evidence. Use a research branch or draft PR, no automatic merge. Keep production HOLD until all required gates are qualified.
5. If toolchain/CI fails, preserve the error and stop the affected action. Keep NAS reconciliation pending until actual authorized fleet access returns. Do not claim remote or NAS writes without receipts.

Next: R22 bounded portable tokenizer with explicit vocabulary and checkpoint identity; then small legally licensed pretrained checkpoint, browser qualification and real media ingestion. R20 adaptive precision and R21 session qualification are the current research candidate; retain all prior gates. R15/R16 integration remains pending. This file is a handoff contract, not a running coding agent.
