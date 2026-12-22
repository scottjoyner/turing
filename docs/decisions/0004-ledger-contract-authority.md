# ADR 0004: Ledger anchors contract truth, not graph data truth

Status: Accepted as architecture direction; chain selection deferred.

Decision: introduce a chain-neutral ContractRegistry interface. A ledger may register canonical contract/schema digests, signer identities, capability grants/revocations, policy/module digests and graph checkpoint commitments. Graph records and large artifacts remain off-chain.

Rationale: contracts and their versioned authority need durable, auditable commitments. Sensor observations, derived geometry and graph topology are changing, large and privacy-sensitive; storing them on-chain is unnecessary and does not make them true.

Trade-offs: consumers must verify both the ledger commitment and off-chain evidence. Ledger finality/reorg, availability, privacy, fees and key governance become explicit adapter concerns.

Consequences:
- The first registry is deterministic and local; no chain is selected.
- WorldPackage, graph events, storage and WASM interfaces remain chain-agnostic.
- A checkpoint commitment proves commitment under ledger rules, not source authenticity or completeness.
- No private footage, embeddings, raw graph payloads or secrets are written to a public chain.
