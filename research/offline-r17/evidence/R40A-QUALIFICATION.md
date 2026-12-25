# R40A — bounded authenticated lifecycle inventory

Base 5147195a7a186f0e3ea8b3c36084f1599850517b. Hypothesis: traversing every authenticated historical R39 index can produce a bounded read-only candidate inventory without treating an old but still referenced chunk as an orphan.

Local Node v22.16.0, isolated temporary workspace. Reconstructed existing chain.mjs exactly: Git blob 9149339407f3d7ad831c1209d26d2ea4ae8d8a6c. Direct Git transport was unavailable (DNS resolution failure); source inspected through GitHub connector. R39 manifest schema reviewed at base, no existing journal/WASM source modifications.

Actual command: node --test web/depth-chunk-lifecycle/test.mjs. Exit 0, 5/5 pass, 206.2886 ms. Synthetic two-manifest fixture: five unique live objects, six references, 477 live bytes, one orphan candidate, one pending file and byte-identical fixture contents after the audit. Additional tests refuse pending tail, incorrect trusted head, wrong stream, truncation, historical object corruption and symlink, authenticated invalid voxel metadata, wrong domain, and inventory budget overflow. Empty genesis and nonregular object-name handling tested. No deletion operation implemented.

Source Git blobs audit.mjs 66bb0121e9e9f838d1b2256ab0a750b2026e7e02; test.mjs 44617351c595db37e21769817e2774e6944647da; raw TAP 1fcece5a5ee89bb40d3f68112abe665f1b757d98.

The tests use synthetic signed metadata, not actual calibrated frames or R39 WASM-generated manifests. No new WASM build, actual replay, full historical qualification, physical crash, memory benchmark, real footage, browser or NAS validation. R39's checked-in 88/88 historical result was not rerun. Historical strict INT8 failure remains unchanged. Full qualify.sh and quality suite not executed in the partial workspace. No garbage collection, writer lock or globally enforced storage quota; directory comparison cannot detect same-name replacement. Production HOLD. No hosted Actions or Fleet Commander calls.
