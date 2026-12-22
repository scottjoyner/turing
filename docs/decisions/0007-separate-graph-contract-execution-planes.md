# ADR 0007: Separate graph, contract, execution and trust planes

Status: Accepted as architecture direction.

Decision: Turing architecture has four independently versioned planes: graph data, contract/control, WASM execution and trust/communication. Cross-plane references are explicit typed IDs and digests, never implicit database joins or shared mutable global state.

Rationale: graph topology evolves at a different rate from contract governance, runtime modules and cryptographic key lifecycles. Separation allows storage, ledger, runtime and crypto implementations to evolve without rewriting world data.

Trade-offs: references and verification steps are explicit; integration requires adapters and version negotiation.

Consequences:
- WorldPackage remains a portable world manifest, not a blockchain transaction.
- Graph events refer to contract/policy versions without embedding ledger-specific transaction formats.
- WASM components request capabilities through the host; they do not self-authorize.
- Ledger commitments reference graph checkpoint roots and vector watermarks, not the entire graph.
