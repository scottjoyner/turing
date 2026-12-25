# R36 — cached incremental journal (published R35-compatible)

From research/offline-r17 with Node 22 and WASM-capable clang/wasm-ld:

    sh web/depth-incremental/build.sh
    sh web/poc013/build.sh
    node --test web/depth-journal-incremental/*.test.mjs web/depth-journal-incremental/test.mjs

The original R35 implementation is retained as r35-original.mjs solely for compatibility tests. The cached implementation preserves the published authenticated domain turing/depth-incremental-journal/v1, record encoding and trusted-head semantics. It verifies the chain and raw prefix on each operation, reuses the private incremental series only for matching records, and drops cache on failure. Original replay ABI remains distinct; do not rewrite old records in place. Explicit adoption is required for a pending successor. Use a private directory and caller-owned key and trusted head. Test fixture keys are public, not production credentials.

See ../../evidence/R36-CACHE-QUALIFICATION.md. Projection-loop counters are not elapsed time or throughput. No browser, power-loss, independent anchor, real sensor or production qualification.
