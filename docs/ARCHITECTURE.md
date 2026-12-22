# Turing architecture

Rust owns portable domain logic and deterministic runtime behavior. WebAssembly is the deployment boundary; the browser host owns DOM, input, GPU APIs and presentation. Host imports are narrow, versioned and capability-checked. CPU WASM is the portability baseline; WebGPU is optional acceleration.

## Ownership
- Turing core/kernel: identifiers, coordinate frames, time, deterministic scheduling, resource budgets, capability grants, event journal and module lifecycle.
- Turing renderer/spatial: scene graph, spatial tiles, LOD, geometry representations, camera and rendering backend.
- Turing ingestion: immutable source registration and offline reconstruction. Originals remain read-only.
- SensorGraph: authoritative semantic/world/context graph and provenance relationships. Turing initially consumes versioned read-only snapshots.
- Magnitude/Strata: deterministic planning and evidence verification. They do not grant permissions or resource admission.
- Agent runtime: proposes typed operations. Host policy validates permissions, freshness, references and budgets before mutation.

## POC 001
A dependency-free browser canvas generates a deterministic synthetic grid, computes a bounded tile neighborhood, evicts tiles outside it, advances a fixed-step camera and exposes logical residency counters. It avoids external assets and build dependencies so the first boundary is testable on the available host.

## Next vertical slice
1. Add a versioned WorldPackage schema and fixture.
2. Load/validate that fixture and record a deterministic event trace.
3. Add Rust core implementation of the same tile-key and manifest rules; compare golden vectors.
4. Add renderer abstraction and scene entities after the data contract is stable.
5. Integrate SensorGraph through a read-only adapter over explicit snapshot IDs.
