# ADR 0005: Versioned WASM components with host-enforced capabilities

Status: Proposed.
Date: 2026-12-22

## Context

The system should run portable Rust logic across browsers and heterogeneous fleet nodes. Treating WASM as a replacement for the entire operating system or hardware stack would create false portability and unsafe ambient authority.

## Decision

Compile portable domain logic to WebAssembly using versioned component interfaces. Maintain separate browser-WASM and WASI/component deployment profiles. Native host adapters provide filesystem, networking, clocks, storage and accelerators only through explicit, scoped imports. CPU WASM is the baseline; WebGPU or native accelerator access is optional and capability-gated.

Every component manifest declares interface/schema versions, content digest, signer, allowed imports, memory/table limits, fuel or deadline budget and compatibility constraints. Host policy grants capabilities; guest modules cannot self-grant. Use native builds and shared golden fixtures to qualify parity before browser deployment.

## Consequences

- Rust remains the source of portable domain behavior.
- Browser APIs and device drivers remain host responsibilities.
- Inference kernels may execute in WASM, but acceleration is a separately granted host capability and must not bypass validation or metering.
- No single WASM ABI or runtime is frozen until a concrete runtime is benchmarked and security-reviewed.
