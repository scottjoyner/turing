# R55D.1 — integrated synthetic temporal reconstruction

From research/offline-r17 with Node 22 and existing projector:

    node --test --test-concurrency=1 web/depth-temporal-fusion/test.mjs web/depth-pose/test.mjs web/depth-stereo/test.mjs web/depth-ingest/test.mjs web/depth-large-store/test.mjs web/depth-large-resume/test.mjs

prepareFrame({left,right,manifest,manifestDigest},expectedHead) takes two exact 4096-byte grayscale rasters and a bounded JSON manifest pinned by the caller. Manifest schema is demonstrated in test.mjs. Fixed policy requires synthetic-rectified label, parent binding, calibration, metric 3D correspondence fit and >=1024 valid depth pixels. Returns existing TURDEP01 bytes and deterministic estimate evidence. This is not an origin authenticator or real-media admission API.

openTemporalFusion(config) wraps existing canonical large-store append/materialize/view/recover. append returns successful durable journal/checkpoint result plus an unkeyed sidecar receipt. Retain input and output digests separately; receipt itself is not atomically durable. Store's existing explicit pending recovery applies if checkpoint publication fails. No real-camera inference or production claim. See ../../evidence/R55D1-QUALIFICATION.md.
