# R51B — authenticated catalog successor authority

From research/offline-r17 on Linux with Node 22, util-linux flock and the existing projector:

    node --test --test-concurrency=1 web/depth-catalog-successor/test.mjs

Use openCatalogSuccessorAuthority({catalog,control,minimumGeneration,initialize:true}) with a newly provisioned private control directory. This version has a distinct generation-receipt domain; do not reuse an R51A control directory. Retain the exact catalog receipt and generation token independently. The catalog schema (cell, partition IDs, coordinates, streams, module hashes, capacities) stays fixed.

Stage independent private destination catalog and partition directories. Preserve every prior frame envelope and its authenticated objects, append only valid successor frames to the staged copies, then publish the destination catalog with the existing catalog publisher. handoff(destination) verifies both complete snapshots and all prior frame prefixes before synchronizing and publishing one generation receipt. Unchanged partition heads are permitted. Reopen the new snapshot explicitly at the exact successor generation. Retired authority handles refuse operations. No automatic discovery or migration. The shared local lock protects cooperating authority operations only; direct legacy APIs remain outside it. This is a snapshot visibility protocol, not an atomic cross-partition write transaction. See ../../evidence/R51B-QUALIFICATION.md.
