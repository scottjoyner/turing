# R53A — bounded catalog surface

From research/offline-r17 with Node 22 and the existing WASM projector:

    node --test --test-concurrency=1 web/depth-catalog-geometry/test.mjs

openCatalogSurface(config) takes the same exact-head configuration as openLargeCatalog. surface({min,max,faceLimit,haloLimit}) returns exposed unit-face rows [x,y,z,direction] for occupied core voxels. Directions 0..5 correspond to -x,+x,-y,+y,-z,+z. A one-voxel query halo removes shared faces across tile and crop seams; bounds remain signed and half-open. Faces sort by z,y,x,direction. Output is limited to 24576 faces and halo occupancy to 4096 rows, with no partial result on overflow. Neighbor metrics count six directions per core voxel; counter and projection metrics come from the catalog query and exclude its authentication/restoration cost.

Absent cells are empty in the admitted catalog only. This is not observed free-space classification, a mesh renderer or a whole-world geometry transaction. Quiescent immutable snapshot required. See ../../evidence/R53A-QUALIFICATION.md. Production HOLD.
