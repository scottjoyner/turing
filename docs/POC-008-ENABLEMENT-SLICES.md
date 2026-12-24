# POC 008 enablement slices

Status: proposed; no runtime qualification implied.

| Slice | Proposed module under crates/turing-core/src/kernel/ | Acceptance |
|---|---|---|
| 008A | task.rs, budget.rs, scheduler.rs | FIFO, unique IDs, checked arithmetic, bounded admission |
| 008B | executor.rs | bounded cooperative steps and cancellation |
| 008C | dependency.rs | reject cycles and missing dependencies; stable tie breaks |
| 008D | budget.rs, WASM host adapter | logical reservations plus independently verified linear-memory maximum |
| 008E | receipt.rs | canonical hashes, capability binding, authenticated receipts |
| 008F | checkpoint.rs | generation fencing, restart and replay |
| 008G | distributed graph adapter | independent verification, partition and duplicate-delivery tests |

Rust owns computational policy; JS transports browser messages. No remote compute fallback. Evaluate Wasmtime (metering reference, not browser runtime), wasm-tools, Candle, Burn, wgpu, petgraph, Automerge and BLAKE3 before adopting dependencies. Require browser WASM compatibility, license review, size and performance evidence. GPU execution is optional and must not be represented as pure WASM computation.

Example graph: source footage -> depth and spatial inference -> voxel reconstruction -> verified world state. Each node binds inputs, outputs, resource budgets and provenance. Preserve SensorGraph ownership and separate ledger authority from execution.

Qualification: deterministic ordering, bounded queue, checked arithmetic, duplicate rejection, cooperative cancellation, native/WASM parity, receipts and browser recovery. Record actual results; no merge or production promotion on untested claims.
