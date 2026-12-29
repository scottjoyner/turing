# R55C — bounded 3D rigid correspondence fit

From research/offline-r17 with Node 22 and the existing WASM projector:

    node --test --test-concurrency=1 web/depth-pose/test.mjs web/depth-stereo/test.mjs web/depth-ingest/test.mjs

fitPose(camera,world,{maxRms,maxResidual}) accepts corresponding 3D coordinates in a common metric unit and returns a row-major 3x4 camera-to-world pose, residual statistics, point count and eigensolver rotation count. Four to 128 correspondences, bounded coordinates, proper quaternion rotation, explicit degeneracy and residual admission. Default thresholds .01 RMS and .03 maximum residual. The estimator is not robust outlier recovery, image feature matching, monocular odometry or real calibration. Input correspondences and scale are caller-supplied. Synthetic exact and noisy fixtures and an actual WASM projection check qualify this additive candidate only. See ../../evidence/R55C-QUALIFICATION.md. Production HOLD.
