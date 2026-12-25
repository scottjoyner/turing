# R38 — bounded signed-coordinate spatial chunk graph

From research/offline-r17:

    sh web/depth-chunks/build.sh
    node --test web/depth-chunks/test.mjs

The additive projector compiles to fixed 256 KiB WebAssembly memory. It projects calibrated TURDEP01 depth samples into signed voxel coordinates [-128,128) on each axis. The host owns a sparse map with 8^3 chunks, maximum 64 occupied chunks (32,768 occupied voxels), six aligned occupancy levels, cross-chunk face suppression and adjacency edges wherever occupied voxels share a face. The full 256^3 address space is not a dense allocation. Coordinates are floored for negative positions; out-of-volume and zero-depth samples are excluded.

createWorld(moduleBytes,moduleHash,{maxChunks}) pins the projector and capacity. append(bytes,frameHash,expectedHead) verifies the digest, calibration, sequence, cell size and capacity before publishing a new state and hash-bound head. A rejected frame leaves the previous snapshot intact. The 16-frame cap is unchanged. WASM projection is separate from the JavaScript sparse map and graph transaction layer; the host memory is not represented by the fixed WASM linear-memory figure.

This is an in-memory candidate, not yet connected to R37's durable journal or authenticated anchor. Full geometry and coarse occupancy are collected per frame. FP64 oracle parity covers binary-exact synthetic fixtures, not arbitrary near-boundary FP32 inputs. No live footage, browser, distributed execution or production activation. Existing implementations untouched.
