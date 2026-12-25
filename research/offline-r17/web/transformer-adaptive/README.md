# R20 adaptive precision
From research/offline-r17:
```sh
node web/transformer-adaptive/sweep.mjs
sh web/transformer-adaptive/build.sh
node --test web/transformer-adaptive/test.mjs
```
TURINGA1 v1 little endian: 32-byte header (magic 8 bytes, ten uint16 fields version/width/heads/layers/FF/vocab/context/count/block size/block count, four zero reserved bytes), 48 eight-byte directory entries (width 1 or 2, three zero reserved bytes, positive FP32 scale bounded by 2/signed max), then sequential 32-weight blocks packed as signed INT8 or little-endian INT16. Minimum 1952 bytes, maximum 3488 bytes. Reject reserved sentinel -128/-32768 and invalid lengths. Expected SHA-256 must be trusted. Host validates format and stages blocks; WASM commits only complete model. FP32 activation/KV cache, no full FP32 weight array. Policy 1 selected by calibration; see [qualification](../../evidence/R20-QUALIFICATION.md). The strict R17 and R19 failure gates are preserved. Not a pretrained model or production candidate.
