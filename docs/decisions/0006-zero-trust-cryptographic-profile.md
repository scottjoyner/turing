# ADR 0006: Zero-trust cryptography uses standard, replaceable profiles

Status: Accepted as architecture direction; detailed suite registration deferred.

Decision: use established protocols and audited implementations, not custom cryptography. TLS 1.3 with workload identity protects service transport. Signed canonical event envelopes bind identity, namespace, partition, epoch, sequence, schema and payload digest. HPKE/AEAD is an option for end-to-end payload confidentiality. Key IDs, purpose separation, rotation, revocation and recovery are first-class contract data.

Rationale: transport encryption, message authenticity, authorization, integrity and source truth are distinct properties. A hash or valid signature must not be treated as proof that an observation is true or that a caller is authorized.

Trade-offs: key management and interoperability are nontrivial. Browser/WASM hosts have different crypto API support and must pass the same golden vectors.

Consequences:
- Capabilities are short-lived, audience-bound and scoped to operations/resources.
- Guest WASM receives only narrow host crypto/key operations.
- Cryptographic suites are identified by versioned IDs for algorithm agility.
- Never store secret keys in graph records or public ledger payloads.
