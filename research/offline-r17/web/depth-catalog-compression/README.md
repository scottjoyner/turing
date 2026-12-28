# R53C — optional deterministic coplanar compression

From research/offline-r17 on Linux with Node 22 and the existing projector:

    node --test --test-concurrency=1 web/depth-catalog-compression/test.mjs

mergeUnitFaces takes an Int16Array of oriented xyzd rows from R53B. It groups by normal and plane and greedily covers occupied unit face cells in deterministic order. Each returned rectangle is [x,y,z,d,width,height]; tangent axes are cyclic after floor(d/2), and positive direction shifts the face one unit along its normal axis. Returns Int16 vertices, Int16 rectangle rows and Uint32 triangle indices. Rectangles are bounded and carry outward-wound triangles. Invalid or over-budget input refuses without partial output.

openCompressedCatalogMesh(config).compress(bounds) wraps the existing exact-head mesh, returns head, cell and compressed typed arrays, and reports baseline versus compressed payload bytes. It constructs the baseline first; no peak-memory reduction claim. Sparse faces can expand, so retain the baseline when compression is not beneficial. Coplanar coverage is exact, but T-junctions may remain; no topology or renderer certification. See ../../evidence/R53C-QUALIFICATION.md. Production HOLD.
