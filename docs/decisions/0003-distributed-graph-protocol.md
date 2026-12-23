# ADR 0003: Distributed graph is a protocol, not a database feature

Status: Accepted as architecture direction; implementation deferred.

Decision: Turing will define a storage-neutral graph federation protocol with stable logical IDs, explicit partition ownership, per-partition event sequences, causal dependencies, snapshot vectors, bounded federated queries and fail-closed freshness/completeness semantics.

The first implementation is a deterministic two-partition simulation over local stores. Start with one authoritative writer per partition and read-only replicas. Cross-partition mutations use durable outbox/inbox and idempotent workflows; no global ACID or arbitrary multi-master writes are assumed.

Rationale: a distributed graph must make ownership, ordering, partial failure, cross-shard edges, snapshot consistency and resource budgets explicit. Hiding these semantics behind a database client would lock Turing into accidental consistency guarantees.

Trade-offs: more protocol work before scale; distributed reads can be partial or stale and must expose that fact. Consensus, replication and partition migration are deferred until the simulation and fault tests justify them.

Consequences:
- Graph protocol and storage engine are independently versioned.
- SensorGraph and FleetGraph remain adapters/candidates, not interchangeable authorities.
- Physical partition IDs never become logical node identity.
- Query results carry snapshot and completeness metadata.
