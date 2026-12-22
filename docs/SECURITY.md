# Security and trust boundaries

## Trust is a set of separate claims

- **Integrity:** a digest detects byte changes.
- **Authenticity:** a signature binds bytes to a registered key.
- **Authentication:** a protocol establishes the peer/workload identity.
- **Authorization:** a capability permits a specific action within a scope and budget.
- **Freshness:** a partition epoch, sequence, snapshot vector or trusted time policy establishes recency.
- **Completeness:** watermarks and reconciliation establish whether required ranges are present.
- **Truth:** none of the above alone proves that a sensor observation or derived geometry is factually correct.

Never collapse these claims into a single `verified=true` field.

## Distributed graph controls

- Every partition mutation is fenced by a monotonically increasing owner epoch.
- Events have stable IDs, per-partition sequence, causal dependencies, payload digest and signer identity.
- Reject sequence gaps, conflicting event-ID replays, stale epochs, owner conflicts and checkpoint divergence.
- A distributed snapshot carries per-partition watermarks and explicit complete/partial status.
- Query fan-out, hop count, visited nodes/edges, bytes, deadlines and concurrency are hard limits.
- Cross-partition workflows use durable outbox/inbox, idempotency and explicit recovery; no hidden global transaction.
- Replicas are read-only until promotion/fencing and recovery have been qualified.

## Contract ledger controls

- Keep canonical contract/schema/policy digests, key registration, capability grants/revocations and checkpoint roots in the contract registry/ledger.
- Keep footage, embeddings, private graph payloads and secrets off-chain.
- Verify contract version, signer status, key purpose, revocation and policy before acting.
- Ledger finality is not a truth oracle for off-chain sensor evidence. Anchoring a checkpoint proves a commitment, not completeness or authenticity of its source data.

## Cryptographic controls

- Use TLS 1.3 for service transport and workload identity; use signed canonical event envelopes for durable authenticity.
- Use vetted signature, KDF and AEAD profiles; optional HPKE for end-to-end encryption. Never design custom cryptography.
- Separate keys by purpose and environment. Support key IDs, validity, rotation, revocation, recovery and compromise response.
- Use short-lived, audience-bound capabilities scoped to operation, namespace, partition, resource limits and expiry.
- Guest WASM modules never receive raw private keys or ambient network/filesystem/device access. Host exposes narrow crypto and signing operations.

## WASM and runtime controls

- Default deny: WASM modules receive no filesystem, network, device or mutation capability unless explicitly granted.
- Validate manifests, schema versions, asset references, lengths, numeric ranges and resource budgets before allocation or execution.
- Bound task queues, memory, cache residency, deadlines and cancellation latency.
- Host owns GPU, camera, network, filesystem, clock and key custody. Component imports are versioned and explicit.
- Agent/LLM output is untrusted proposal data. Validate schema, snapshot freshness, permissions and deterministic preconditions outside the model.
- Browser cache is disposable. Persistent commits require explicit, auditable host operations.

## Data custody

- Preserve original footage read-only. Derived assets include source hashes, calibration metadata, software/model versions and confidence.
- Do not publish personal footage without rights and privacy review. Define face/plate handling before external distribution.
- No hidden downloads. Model weights and world assets are separately consented, hash-verified and resumable.
- NAS is immutable/cold artifact storage for backups and checkpoints, not a shared live database quorum.
