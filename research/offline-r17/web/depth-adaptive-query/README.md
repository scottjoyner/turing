# R52A — bounded adaptive query strategy

From research/offline-r17 on Linux with Node 22 and the existing projector:

    node --test --test-concurrency=1 web/depth-adaptive-query/test.mjs

openAdaptiveView({journal,checkpointDir,head}) opens a private authenticated exact-head view through the existing writable-store read interface. query({min,max,limit,strategy}) takes integer half-open local bounds, at most 4096 returned rows, and strategy auto (default), point or clip. Point enumerates at most 4096 coordinates, clip scans intersecting resident chunks. Auto chooses point only if 4*volume <= resident chunk count and within point budget. Logical work counters exclude authentication and restoration. Weight 4 is a heuristic, not calibrated time. The initial qualification shows reduced proxy work but slower observed query timing, so this is an experimental candidate, not a replacement default for existing APIs. Reopen explicitly to observe a newer trusted head. See ../../evidence/R52A-QUALIFICATION.md.
