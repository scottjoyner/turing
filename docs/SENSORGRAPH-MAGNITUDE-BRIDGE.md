# SensorGraph–Magnitude bridge: first interoperability gate

Status: research POC; no live SensorGraph connection or production trust.
Date: 2026-12-22.

## Finding

Magnitude already contains `SensorGraphSourceEvidenceV1` in
`strata-knowledge/src/sensorgraph.rs`. It accepts the v1 envelope,
recomputes a domain-separated SHA-256 receipt and converts the result
into a typed `SourcePin`. The trust label is deliberately restricted to
`source-reported-unverified`; a matching receipt is integrity, not
producer authentication.

Turing now carries the exact upstream golden fixture, a JSON Schema,
and a browser-compatible verifier that independently reproduces the
same byte layout. The verifier rejects duplicate JSON keys before
parsing, unknown fields, out-of-range values, altered receipts and
attempted trust elevation.
## Exact receipt contract

Digest input is the concatenation of:

1. UTF-8 domain `sensorgraft.strata.evidence.v1\0`;
2. `source_id` as little-endian u32;
3. `source_version` as little-endian u64;
4. 32 raw bytes of `query_identity`;
5. 32 raw bytes of `snapshot_id`;
6. `value` as little-endian i64.

The JavaScript verifier conservatively accepts only safe-integer
versions because JSON numbers cannot exactly represent all u64 values.
This is a deliberate interoperability bound, not a change to the Rust
producer contract.

## Boundaries and next gate

- This validates a supplied envelope; it does not query SensorGraft.
- The envelope's namespace is metadata but is not included in the v1
  receipt digest. Callers must bind namespace through a separately
  pinned query identity or a future versioned contract.
- No signature, independent high-water witness, source completeness,
  authorization, or anti-rollback guarantee is established.
- The next integration step is a read-only SensorGraft snapshot adapter
  that emits this exact envelope from a pinned namespace/revision/query,
  followed by Magnitude SourcePin conversion and ReceiptJournal recovery.
- Do not enable graph writes, agent dispatch, or world-state promotion
  from this evidence alone.

## Verification

Run `npm test`. Rust/WASM compilation remains pending because this
host currently has no Rust toolchain. The tests prove JavaScript
receipt parity against the checked-in Magnitude golden fixture only.

## Source audit snapshot

Inspected local Magnitude source files (the worktree's Git indirection points
to a missing common Git directory, so these hashes are file identities only,
not a verified commit identity):

- `sensorgraph.rs`: `5bdf54dcf72a21fcf4d3adf5e876c832170b5f90a016aaaab37a96ab9a84b7df`
- `pinned.rs`: `04c8f7d52ae65b43863fdf4b88819ea91d792b3021a4e672fcadceb4f3d6391b`
- `incremental.rs`: `256396148375b85f0e81d0316fc908cf7061f680bd8e1227b57030427f4471be`
- `journal.rs`: `0eb9fd12fb186d4c590ddded4abf1cababc90ba081c6c6fba65bc47f4e0b7409`

Turing's browser POC and evidence-contract tests pass 7/7. Rust/WASM
build and live SensorGraft/Magnitude integration are not qualified.
