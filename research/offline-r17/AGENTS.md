# Offline engineering contract
Scope: research/offline-r17 and additive research siblings only. Use branch research/r17-fleet-independent or new research branches based on it. Do not overwrite the Rust engine, main, or newer fleet-only snapshots. No force pushes, secrets, external deployment, paid resources, private footage or fleet endpoint calls.

For every bounded iteration:
1. Read the current README and latest evidence; record base commit and exact hypothesis.
2. Keep the R17 INT8 baseline, oracle and strict FP32 gate intact. Create additive candidate(s); use deterministic fixtures and a separate holdout. Test malformed inputs, transactional loading, memory limits and deterministic replay.
3. Run sh qualify.sh and sh qualify.sh quality. Run candidate-specific tests and publish actual output/exit codes, sizes, max errors and token agreement. Never treat a missing or skipped test as a pass.
4. Commit code, test, reproduction instructions and evidence. Use a research branch or draft PR, no automatic merge. Keep production HOLD until all required gates are qualified.
5. If toolchain/CI fails, preserve the error and stop the affected action. Keep NAS reconciliation pending until actual authorized fleet access returns. Do not claim remote or NAS writes without receipts.

Next: R23 train or obtain a properly licensed tiny compatible model and establish meaningful held-out sequence prediction; then portable pretrained checkpoint, browser qualification and real media ingestion. R20 adaptive precision, R21 session qualification and R22 tokenizer/text manifest are the current research candidate; retain all prior gates. R15/R16 integration remains pending. This file is a handoff contract, not a running coding agent.

## CI budget policy (2026-12-25)
Scott requests substantial local development before using GitHub Actions, preserving CI capacity for later iOS builds. Default to local compilation, tests and evidence, then batch verified changes into research commits with [skip ci] in the commit message. The dedicated offline research workflow is manual-dispatch only; do not initiate or rerun Actions automatically. Retain historical failing gates and all workflow jobs for deliberate milestone qualification. If dispatch is unavailable on a research-only workflow, do not change main to enable it without approval. Do not alter other repositories or iOS workflows. Report actual local test evidence and distinguish deliberately skipped hosted CI from a hosted pass. If local execution is unavailable, commit explicitly unqualified work only when appropriate; never fabricate evidence.
