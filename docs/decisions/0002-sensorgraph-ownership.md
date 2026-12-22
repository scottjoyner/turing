# ADR 0002: SensorGraph remains the semantic graph authority

Status: Accepted for prototype; subject to the distributed graph foundation.

Decision: Turing defines versioned read-only adapters and consumes explicit SensorGraph snapshots/events. It does not fork SensorGraph or couple world packages to SensorGraph's physical storage format.

Scope clarification: SensorGraph is the semantic/sensor graph implementation and source of provenance/query semantics in the current integration. It is not automatically the global distributed-consensus protocol, contract ledger, key registry or authorization authority. Turing's graph federation protocol defines cross-partition identity, ownership, causal ordering, snapshot vectors and bounded query semantics. Backends such as SensorGraph and FleetGraph can implement adapters where their semantics qualify.

Rationale: avoid duplicate graph truth while keeping federation, storage and ledger decisions reversible. Preserve provenance and recovery guarantees; do not let a local embedded database silently define distributed consistency.

Trade-offs: graph-dependent Turing features are constrained by explicit snapshot/query contracts. Cross-partition features remain unavailable until the federation protocol and adapter are qualified.
