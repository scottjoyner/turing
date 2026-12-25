# Monotonic session wrapper

Use `openMonotonicJournal({...config, minimumHead})` from `monotonic.mjs`. The minimum is mandatory; use genesis only for deliberate new provisioning. Retain `session.minimumHead()` in independently protected custody after every acknowledged operation or verified external extension. Every recovery, append and adoption checks the remembered floor. Pending successors do not raise it until adopted. Reopen with the externally retained minimum. Existing anchor and journal formats are unchanged. The wrapper assumes cooperating writers; no concurrent malicious filesystem mutation, remote trust domain or power-loss certification is claimed.

Run `node --test web/depth-anchor/monotonic.test.mjs` from research/offline-r17 after the existing incremental WASM build. See ../../evidence/R37-MONOTONIC-QUALIFICATION.md.
