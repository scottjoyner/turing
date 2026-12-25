# R18 mixed precision
Read [qualification evidence](../../evidence/R18-QUALIFICATION.md).
From research/offline-r17:
    sh web/transformer-mixed/build.sh
    node --test web/transformer-mixed/test.mjs
    node web/transformer-mixed/sweep.mjs
Fixed format TURINGM1, little endian: header 32 bytes, FP32 weights 512 (original offsets 0–383 and 1408–1535), 32 FP32 scales, 1024 INT8 layer weights (original offsets 384–1407). Fixed architecture and mask; unknown formats refused. Digest must come from a trusted expected source for authenticity. No new runtime dependencies. R17 stays unchanged. Candidate is not promoted.
