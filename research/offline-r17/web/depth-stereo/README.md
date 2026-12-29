# R55B — experimental rectified stereo estimator

From research/offline-r17 with Node 22 and the existing WASM projector:

    node --test --test-concurrency=1 web/depth-stereo/test.mjs web/depth-ingest/test.mjs

estimateStereo(left,right,{fx,baseline,maxDisparity,uniqueness,maxMeanSAD,minTexture}) takes two 4096-byte grayscale rasters and explicitly supplied focal length in pixels and baseline in meters. Fixed 5x5 SAD and bounded positive integer disparities; texture, uniqueness, cost, left-right consistency and depth range rejection. Returns detached disparity Uint8Array, depth Float32Array in meters, work and rejection counts. Missing values are zero. Input rectification/synchronization/calibration are caller preconditions, not established by this implementation.

Tests use generated shifted textures, known integer disparities and actual existing WASM projection. Scored interior excludes search borders and discontinuity margin. Not a monocular depth or camera pose solution, no real-media admission or default integration. See ../../evidence/R55B-QUALIFICATION.md. Production HOLD.
