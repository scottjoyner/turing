# R51C — larger-world authenticated catalog

From research/offline-r17 on Linux with Node 22 and the existing projector:

    node --test --test-concurrency=1 web/depth-large-catalog/test.mjs

publishLargeCatalog({dir,key,stream,cell,partitions,locators}) authenticates up to eight large-world partitions (128 chunks each). Partition records use id, tile, stream, moduleHash, maxChunks and exact head. Locators use id, dir (journal), checkpointDir, key and moduleBytes. Supply separate private nonnested directories and independently provisioned keys. Stage and synchronize all data before publication. Retain the returned exact catalog receipt separately.

openLargeCatalog takes the same local locators plus expectedHead. summarize() verifies all partitions and returns their exact head vector and state commitments. query({min,max,limit}) uses half-open global voxel bounds, tile origins 256 times each tile index, and verifies only intersecting partitions. Counter visits describe the selective query after checkpoint authentication and restoration; they exclude full selected checkpoint verification. Global output limit is 4096 rows. Keep snapshots quiescent and reopen a new authenticated catalog for changed partition heads. The older catalog and generation formats are unchanged. No generation handoff integration, mixed-format catalog or atomic cross-partition write transaction is provided. See ../../evidence/R51C-QUALIFICATION.md.
