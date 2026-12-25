# R37 — independently persisted spatial journal head

From research/offline-r17:

    sh web/poc013/build.sh
    sh web/depth-incremental/build.sh
    node --test --test-concurrency=1 web/depth-anchor/test.mjs web/depth-journal-incremental/test.mjs web/depth-migration/test.mjs

Create private local POSIX journal and anchor directories, preferably on independently protected storage. Use distinct stream names and independently generated HMAC keys (the API checks key object identity, not equality of secret material). Pin the incremental WASM module hash. Provision with openAnchoredJournal({journal,anchor,initialize:true}) only for a new empty journal. Subsequent opens omit initialize. Never automatically recreate a missing anchor.

Append(frame,digest,expectedHead) first checks the authenticated anchor, then publishes a journal frame and independently publishes an anchor receipt with a no-overwrite link. The anchor is HMAC-chained and bound to the journal stream and module digest. recover() uses its latest durable receipt; recover({allowPending:true}) explicitly exposes a verified unanchored successor if publication was interrupted. adopt(expectedHead,successor) validates the actual successor before advancing the anchor. Callers must not treat a pending head as acknowledged.

An intact anchor detects journal rollback. If both stores are rolled back together, a separately preserved minimumHead is necessary; this is not hardware-backed monotonic storage or distributed consensus. Directory replacement and malicious concurrent mutation are outside the cooperating-writer model. The phase callback is for crash tests only. No existing journal is modified by provisioning; migration into an already populated journal requires a future explicitly authorized adoption protocol. Test keys are public fixtures.

Production HOLD. Full qualification and physical power-loss testing remain pending.
