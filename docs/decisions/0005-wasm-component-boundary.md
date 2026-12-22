# ADR 0005: WASM components are the portable execution boundary

Status: Accepted as architecture direction.

Decision: Rust domain components must build natively and to WASM where practical. Use explicit, versioned component interfaces (WIT/component model) and capability-granted host imports. CPU WASM is the portability baseline; WebGPU and fleet accelerators are optional host capabilities.

Rationale: validators, codecs, graph query planners, policy engines and deterministic simulation can share one implementation across browser, server and fleet hosts. The host remains responsible for OS, filesystem, network, GPU, clocks, sensors and secure key custody.

Trade-offs: adapters and ABI versioning add work. Native/WASM golden parity and host conformance tests are required.

Consequences:
- No ambient filesystem/network/device access for guest modules.
- No claim that all infrastructure or hardware drivers execute inside WASM.
- Component ABI, graph protocol, storage and ledger adapter version independently.
