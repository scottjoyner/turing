# R40A — authenticated read-only chunk lifecycle inventory

From research/offline-r17 with Node 22:

    node --test web/depth-chunk-lifecycle/test.mjs

auditObjects({dir,key,stream,moduleHash,maxChunks,expectedHead,maxEntries}) verifies the exact caller-trusted R39 manifest chain and original frame hashes, then traverses every historical index and verifies referenced object digests, canonical JSON, chunk coordinates and voxel metadata. It reports unique live objects and bytes, historical index/chunk references, regular unreferenced object-name candidates, pending files and unexpected directory entries.

The scan is bounded to at most 4096 directory entries, sixteen manifests, sixty-four chunks per index, 512 voxel records per chunk and 24 KiB per read. It refuses unadopted tails and does not follow object symlinks. Repeated references are counted but objects are read once. The directory name/type inventory is compared before and after; this is not a filesystem snapshot or a concurrency lock. Quiesce writers and use a trusted private directory.

No file writes or deletion are performed. A candidate might be an in-flight unpublished object or a malformed orphan; the report is not deletion authorization. It does not execute WASM, parse calibration, verify geometry against frame replay, or enforce observation conservation. Run the R39 journal's own recovery separately for those guarantees. The new tests use synthetic HMAC-authenticated metadata and placeholder frame bytes; not a live R39 journal integration test. Actual sweep, storage admission quota, independent anchor integration and checkpoint recovery remain pending. Production HOLD.
