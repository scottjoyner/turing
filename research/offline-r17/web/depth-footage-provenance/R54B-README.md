# R54B — pinned provenance and supplied raster calibration

From web/depth-footage-provenance:

    PYTHONDONTWRITEBYTECODE=1 python3 -m unittest -v test_calibration test_ingest

calibration.verify_bundle(directory, expected_receipt_sha256, real=False) checks the pinned R54A receipt and complete staged-source and RGB hashes, including individual frame receipts. Supply an independently retained receipt digest. NAS mode requires real=True, the approved TURING_NAS_SOURCE, and the existing media admission guards. Never use the local fixture path to bypass real-media custody. The functions are read-only and return private provenance; do not print or publish real-media hashes or receipts.

calibrated_envelope(directory, expected_receipt_sha256, calibration_bytes, expected_calibration_sha256, real=False) additionally checks an explicitly supplied JSON document with version turing/raster-calibration/v1, source_sha256, width, height, model rectified-pinhole, pixel_centers integer, fx, fy, cx, cy. It returns the mathematically transformed 64x64 raster intrinsics and source/frame provenance. Calibration is supplied and pinned, not metrology verified; depth and pose remain NOT_ESTIMATED. No distortion correction or physical camera inference.

Protected quiescent directories required. No automatic discovery, real-media retry, output persistence or deployment. See ../../evidence/R54B-QUALIFICATION.md. Production HOLD.
