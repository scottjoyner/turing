# R55D.2 — durable estimate object reconciliation

From research/offline-r17 on Linux, Node 22 and existing projector:

    node --test --test-concurrency=1 web/depth-temporal-evidence/test.mjs

openEvidenceFusion({evidenceDir,dir,journal}) uses distinct private protected directories and the existing large-store configuration. Single cooperative writer only. materialize(genesis) initializes the derived checkpoint. stage(input,parent) publishes bounded content-addressed synthetic evidence; independently retain the returned objectDigest. commit(objectDigest,parent) reproduces exact frame bytes from the pinned object and appends through canonical store. recover(objectDigest,parent) explicitly checks a single successor against authenticated journal and exact frame bytes, returning STAGED_ONLY or RECONCILED. No implicit adoption.

The existing journal does NOT commit unique source-object identity; different source objects can reproduce identical frame bytes. Reconciliation is frame-equivalence plus caller pin, not original source identity proof. No multi-file atomicity, multi-writer lock, power-loss, real sensor or production qualification. See ../../evidence/R55D2-QUALIFICATION.md.
