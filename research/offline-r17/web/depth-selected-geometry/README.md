# R55D.3A — authenticated selected geometry

From research/offline-r17 on Linux with Node 22 and the existing projector:

    node --test --test-concurrency=1 web/depth-selected-geometry/test.mjs

The existing selection authority now offers publishCatalog({dir,key,stream},selection,frame) and mesh(spec,selection,frame,catalogHead,bounds). Use a distinct private local catalog directory, key and stream. Retain the returned selection/frame/catalog receipt tuple independently. Catalog publication is for the exact completed temporal state, one partition at origin. Consumer verifies selected evidence digests and authenticated journal/checkpoint bindings and refuses pending, stale or mismatched receipts. All operations use the cooperative selection lock. Mesh uses existing R53B bounded indexed output; no estimator re-execution. The catalog locates live storage, not an independent historical snapshot. Do not bypass authority through legacy writers; no atomic cross-file transaction. See ../../evidence/R55D3A-QUALIFICATION.md. Production HOLD.
