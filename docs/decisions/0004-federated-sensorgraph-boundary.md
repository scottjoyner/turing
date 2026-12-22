# ADR 0004: Federated SensorGraph with explicit authority boundaries

Status: Proposed.
Date: 2026-12-22

## Context

World context must be queryable across nodes, while local operation, provenance and trust boundaries remain explicit. A distributed graph should not become a universal mutable database or implicit authorization service.

## Decision

SensorGraph remains the authority for semantic/world entities, relationships, temporal context and provenance. Turing consumes pinned, versioned snapshots through a read-only adapter first. Federation exchanges signed, bounded, typed graph deltas and content references; each receiver validates peer identity, authorization, schema, sequence, source pins, resource bounds and conflict policy before local acceptance.

Use causal metadata by default. Adopt CRDT merge semantics only for individual types with a proven associative/commutative/idempotent merge rule. Ownership, permissions, geometry and contract state require explicit conflict resolution and may require quorum or operator review. Partition behavior is specified per operation; no global consistency guarantee is implied.

## Consequences

- Local nodes remain useful without a central coordinator.
- Cross-node replication is an explicit protocol, not database file sharing.
- Graph retrieval is context, never proof of authorization, freshness or resource admission.
- Bulk assets remain in content-addressed stores; graph nodes hold references and lineage.
- A future federation service can be replaced without changing Turing's domain model.
