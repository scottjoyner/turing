# R54A — bounded video provenance pilot

Host-side Python 3 and FFmpeg/ffprobe adapter. From this directory:

    PYTHONDONTWRITEBYTECODE=1 python3 -m unittest -v test_ingest

The test generates a disposable synthetic local video. The CLI takes an existing local source and a new output directory. For NAS input or output, the --nas-real flag is required, with TURING_NAS_SOURCE explicitly set to the independently approved CIFS mount source. The flag applies the fleet RAM/swap and I/O PSI guards and validates the approved NAS mount identity. Do not use the synthetic path to bypass real-media admission. Original sources remain read-only; staged source, selected RGB frames and hash receipt stay on the approved NAS for real-media runs. An incomplete output directory is not a valid receipt; preserve it for review, never overwrite or automatically retry.

Four selected decode ordinals, 64x64 RGB24, fixed area resize and repeated decode parity. The receipt records filter PTS, not camera or UTC time. This is not calibrated depth or pose. No publication of private media, paths or hashes. See ../../evidence/R54A-QUALIFICATION.md. Production HOLD.
