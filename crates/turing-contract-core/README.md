# turing-contract-core (POC 002A)
This is a **structural validator prototype**, not an authenticated contract system.
No signature verification, canonical serialization, revocation, independent monotonic state, transport, distributed consensus or WASM parity has been implemented.
No dependency on SensorGraph or the ledger is introduced.
Run `rustc --edition=2021 --test src/lib.rs -o /tmp/turing-contract-tests && /tmp/turing-contract-tests` on an admitted build host.
Security gate: DO NOT use this validator to authorize production execution.
Next: typed WorldPackage; canonical vectors; reviewed crypto; independently persisted generation; WASM parity.
