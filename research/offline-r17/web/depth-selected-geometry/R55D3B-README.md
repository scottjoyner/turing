# R55D.3B — bounded operation-scoped view reuse

From research/offline-r17 on Linux with Node 22 and existing projector:

    node --test --test-concurrency=1 web/depth-selected-geometry/test.mjs

Use existing openSelectionAuthority and mesh(spec,selection,frame,catalogHead,{min,max,strategy:'reuse'}). Baseline remains the default. Reuse consumes the exact authenticated checkpoint view already admitted within the current cooperative selection lock; no persistent cache. Evidence validation and all output bounds remain in effect. Returned reuse metadata accounts for the admission restoration; metrics.partitionVerifications counts additional mesh restorations. Pure surfaceFromView/meshFromSurface helpers do not authenticate their inputs. Never substitute an arbitrary unverified view for authority admission. See ../../evidence/R55D3B-QUALIFICATION.md. Synthetic single partition only; no real-browser or production qualification.
