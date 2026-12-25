# R22 portable tokenizer and text-session manifest

Build and test from research/offline-r17:

    sh web/tokenizer/build.sh
    sh web/transformer-adaptive/build.sh
    node --test web/tokenizer/test.mjs web/transformer-adaptive/test.mjs web/transformer-adaptive/session.test.mjs

See [qualification evidence](../../evidence/R22-QUALIFICATION.md).

TURVOC01 little-endian format: 8-byte magic, uint16 version 1, uint16 vocabulary count (1–256), uint16 max token bytes 32, uint16 zero reserved, then count records of one unsigned byte length (1–32) followed by strict UTF-8 bytes. Order defines zero-based IDs; duplicates, malformed UTF-8, extra/truncated bytes are refused. Longest-match trie, no normalization or backtracking, fail on unknown text. 4096 byte input/output limit. The WASM bank is transactional and fixed at 256 KiB.

Canonical UTF-8 JSON text-session manifest is an array ["turing/text-session/v1", tokenizerSha256, vocabularySha256, modelSha256, checkpointSha256, 16, 32]. SHA-256 manifest digest must be provided by a trusted caller. It binds artifacts, not training semantics or identity of the author. Synthetic decoder vocabulary only 16 entries; no natural-language generation claim. Host JS uses standard WebAssembly and WebCrypto APIs. No npm dependencies.

CI is intentionally local-first. Do not invoke hosted Actions for every research commit.
