# ADR 0003: Keep the contract ledger out of the world data plane

Status: Proposed.
Date: 2026-12-22

## Context

Turing needs portable contracts, interoperable components, trust-root lifecycle and verifiable federation. A distributed ledger is attractive as a shared source of contract commitments, but world data is high-volume, mutable, privacy-sensitive and often large.

## Decision

Treat a ledger as an optional trust/control-plane witness only. It may anchor versioned schema digests, approved component/model manifest digests, signer lifecycle, revocations, policy versions and checkpoint commitments. Keep graph contents, footage, embeddings, geometry, model weights and simulation events off-chain in content-addressed stores.

Begin with signed manifests and an append-only local transparency log with independently witnessed checkpoints. Do not select a chain, token or consensus protocol until there is a documented multi-operator trust requirement and governance model.

## Consequences

- Core APIs depend on a replaceable contract-verification interface, not a chain SDK.
- Ledger inclusion is not proof of artifact availability, correctness, producer truth or authorization.
- Anti-rollback requires independently protected monotonic witness state; a self-reported hash chain is insufficient.
- Operational and privacy costs remain bounded while the threat model is tested.
