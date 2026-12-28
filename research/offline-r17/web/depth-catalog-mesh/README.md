# R53B — deterministic bounded indexed catalog mesh

From research/offline-r17 with Node 22 and the existing projector:

    node --test --test-concurrency=1 web/depth-catalog-mesh/test.mjs

openCatalogMesh(config) accepts an exact-head R51C catalog configuration. mesh({min,max,tileLimit,faceLimit,vertexLimit}) divides half-open signed global bounds into 8-cube grid cores. R53A supplies occupancy halos so shared faces are suppressed even outside the core. At most 128 cores, 32768 faces and 65536 shared vertices. The returned Int16Array vertices contain xyz integer lattice triples, Uint32Array triangles contains outward-wound index triples, and Int16Array faceRows contains xyzd unit faces sorted canonically. Multiply positions by cell for physical units. Face row i corresponds to triangles 2i and 2i+1. No partial result on budget failure.

Exact catalog snapshot must remain quiescent throughout the operation. No arbitrary large-world mesh, physical free-space inference, greedy merging, material or renderer integration. Payload bytes exclude JS working allocations and checkpoint authentication costs. See ../../evidence/R53B-QUALIFICATION.md. Production HOLD.
