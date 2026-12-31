# R56 cumulative CPU rendering qualification

Base 46636bac2b69aeb715e4a4cd221fa266db339e0e. Direct three-arm comparison (original, allocation reduction, projection reuse) on two retained synthetic four-region catalogs. The benchmark uses existing stagePartitions and externally retained catalog digest files to decode the exact geometry before timing. No runtime changes. Rechecked prior catalog archive SHA256SUMS 46/46. Recovered completed benchmark and root logs after the previous connection timeout; root 50/50.

| Mesh | Triangles | Vertices | Original median ms | Allocation median ms | Latest median ms | Direct cumulative ratio |
|---|---:|---:|---:|---:|---:|---:|
| Small | 1356 | 760 | 8.344 | 3.667 | 3.221 | 2.591x |
| Large | 3692 | 1972 | 19.733 | 7.089 | 5.554 | 3.553x |

Nine frames per timed batch, six warmups per arm, 24 balanced three-arm batches per mesh, all six permutations repeated four times. Latest beats original 24/24 on each mesh and allocation-only 24/24 small, 23/24 large. Medians are the upper middle sample of each even-sized set, as explicitly implemented by the harness. Small ranges 8.125–10.772 / 3.400–4.546 / 2.891–3.409 ms; large ranges 19.407–21.263 / 6.896–8.821 / 5.219–7.276 ms. Exact pixel/depth/visible-face parity: 1474560 entries of each kind per mesh across two optimized arms versus original and 45 cameras; 2949120 total per kind. Identical work counters, zero clipped triangles on this geometry grid; independent root analytic oracle covers clipping. Node v22.23.4, same process and host; excludes decode, display, parity tests. Not a statistical confidence bound, real-footage, memory, cross-host, GPU or production qualification. No runtime or native integration changes. Trace freshness not verified.

Reproduce: extract perspective.mjs from e5c21e6c1a5b45a3bb3291707a0d110134db370d and 818a97a49c74dd947b477d98f97e4917529b7250 as separate absolute-path modules. Their SHA256 respectively 496714d46398f651009f3ced433b2abcd68a403c99e959e83d486b0aa8894dd5 and 9e2a6e8607af879434996a548fb2cf7933f66960ba74b08adb25c4d0b3b6d2ae. Run node research/offline-r17/web/selected-navigation/cumulative-bench.mjs BASE_MODULE ALLOCATION_MODULE CATALOG_ROOT using /nas/fileserver/backups/turing-r56d2f-host-planner-20261230.nuvgsF as catalog root. Raw samples and independent catalog pins in R56-RENDER-CUMULATIVE.json. Production HOLD.
