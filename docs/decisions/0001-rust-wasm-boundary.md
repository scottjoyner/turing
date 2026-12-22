# ADR 0001: Rust core with browser WASM host

Status: Accepted for prototype.

Decision: Rust is the primary systems language. Portable core logic compiles natively for tests and to browser WASM. JavaScript/TypeScript remains the thin browser host.

Rationale: one source of truth for deterministic domain logic, native testability and a portable sandbox boundary.

Trade-offs: WASM host integration adds complexity; native and browser behavior must be checked against shared golden fixtures.
