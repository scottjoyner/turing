# R55A — supplied calibrated depth and pose packaging

From web/depth-calibrated-package with Python 3, Node 22, FFmpeg and the existing projector:

    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=../depth-footage-provenance python3 -m unittest -v test_package test_calibration test_ingest

package_depth.package_frame(directory, receipt_pin, calibration_bytes, calibration_pin, samples_bytes, samples_pin) requires the independently pinned R54B artifacts and a separate source/frame-bound depth and pose document (see test fixture). Input depth convention is axial camera Z in meters, pose is proper rigid row-major camera-to-world 3x4, cell and translation are meters; zero depth is missing. Sequence is the selected RGB frame's verified ordinal position. Returns exact existing TURDEP01 bytes and an unsigned integrity receipt. Real=True is explicitly refused. This is a supplied-data adapter, not an estimator. Generated RGB and synthetic depth are unrelated; do not infer scene accuracy from this test. oracle.mjs checks cross-language byte parity and actual existing WASM projection against independent analytic fixture coordinates.

No private media, capture authentication, physical calibration, real depth/pose or rendering qualification. See ../../evidence/R55A-QUALIFICATION.md. Production HOLD.
