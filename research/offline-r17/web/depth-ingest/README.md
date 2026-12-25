# R30–R31 calibrated depth ingestion and transactional multi-frame reconstruction

From research/offline-r17 with Node 22 and WASM-capable clang/wasm-ld:

    sh web/poc013/build.sh
    node --test web/depth-ingest/test.mjs

TURDEP01 is a little-endian binary depth frame: 8-byte magic; uint16 version, width, height, reserved; uint32 sequence; five FP32 values fx, fy, cx, cy, cell size; 12 FP32 camera-to-world pose entries (row-major 3x4); 8 reserved zero bytes; width*height FP32 depth samples in row-major order. Header 96 bytes, maximum frame 16,480 bytes. Zero depth means missing observation. Depth and translation use the same unit as cell size; the format does not assign a physical unit. Camera convention is +Z forward. The grid is 32 cubed with origin offset 16 cells. Calibration and proper rigid pose are validated after serialization. No automatic pose estimation.

createSeries takes trusted expected module SHA-256. append takes frame bytes, trusted frame SHA-256, and the expected current sequence/head. It replays a maximum of 16 admitted frames into a fresh existing WASM fusion instance before committing the new state. Cell size is immutable within a series. Zero/missing and out-of-grid observations are not counted. Saturation of the old uint16 voxel count causes conservation failure and atomic rejection. Result includes per-frame accepted counts, occupied voxel counts, exposed face coordinates, and six coarse occupancy levels. SHA-256 heads bind prior head, frame and resulting state; these are unkeyed integrity digests, not signatures or independent attestation. Caller must retain a trusted head. In-memory only; no disk recovery, network consensus, or asynchronous parallel fusion. Replay cost grows with series length. No changes to earlier kernels or model weights.

Geometry tests use synthetic binary-exact coordinates and known poses; arbitrary noisy sensor calibration and boundary behavior are not independently qualified. No real footage processed. See ../../evidence/R30-R31-QUALIFICATION.md.
