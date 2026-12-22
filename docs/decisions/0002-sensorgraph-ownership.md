# ADR 0002: SensorGraph remains authoritative

Status: Accepted for prototype.

Decision: Turing defines a versioned read-only adapter and does not fork or migrate SensorGraph.

Rationale: avoid duplicate graph truth, preserve provenance/recovery guarantees and keep integration reversible.

Trade-offs: graph-dependent Turing features are constrained by available snapshot/query contracts.
