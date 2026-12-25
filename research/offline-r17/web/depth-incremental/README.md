# R34 incremental fusion

From research/offline-r17 (Node 22, clang and wasm-ld):

    sh web/poc013/build.sh
    sh web/depth-incremental/build.sh
    node --test web/depth-incremental/test.mjs

Reuses TURDEP01 and the 16-frame bound. A separate fixed 2 MiB WASM instance stages a sparse list of touched voxels for one frame, exposes a prospective snapshot to the trusted host, and commits only after conservation, geometry collection and state hashing. Counts are uint32, explicitly capped at 65536 per voxel; no silent saturation. Only new samples are projected on each append; full-grid occupancy and mesh collection still run per update. Host validates proper rigid pose; raw WASM admission only checks finite bounds and completeness. The distinct incremental head domain and module ABI are not interchangeable with the original replay journal. No durable incremental publication, migration, or real sensor ingestion yet. Existing R32–R33 journal stays unchanged. See ../../evidence/R34-QUALIFICATION.md.
