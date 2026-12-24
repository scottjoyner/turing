# POC 008 — bounded computational kernel

Status: proposed, not qualified. Baseline: 763a1ef432c8f88c9207c961f9367b7ae7f41ae9.

## Contract
Rust owns deterministic admission and scheduling; JavaScript transports messages. Start with a bounded FIFO queue, unique task IDs, explicit work units and checked arithmetic. Reject invalid or over-budget work before mutation. Cancellation must be cooperative between bounded steps; worker termination is recovery, not proof of cancellation. Logical memory reservations are not a hard WASM heap ceiling. Add a separately verified linear-memory maximum before claiming isolation.

## Delivery slices
1. Dependency-free Rust scheduler and unit tests.
2. WASM exports and worker protocol with generation IDs; reject stale replies.
3. DAG validation (missing dependencies, cycles, deterministic tie-breaking).
4. Capability binding to existing graph contracts; deny by default.
5. Canonical input/output hashes and checkpoint receipts; hashes alone are not signatures.
6. Browser restart and distributed replay qualification.

## Acceptance
Native and WASM parity; bounded queue and work; duplicate and overflow rejection without state mutation; cancellation and restart; deterministic replay. Proposed campaign: 10,000 replay cases, 1,000 DAG cases, 100 resource negatives, 100 cancellation cases, 100 restart cases. Record actual denominators, environment, commit and failures. No production admission until independent evidence exists.

## Scope
No remote inference fallback. Tensor execution, local LLMs, rendering and footage reconstruction remain subsequent work. Preserve SensorGraph ownership and separate ledger contract authority from execution. Do not merge into default branch before review. Archive source, test logs and SHA-256 manifest to NAS when available.
