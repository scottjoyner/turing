# R56B.1 selected perspective navigation

Uses canonical selected-browser TURMESH1 artifact; no additional wire format. Run Node with TURING_FIXTURE pointing at the verified synthetic R56A browser-output directory:

    TURING_FIXTURE=/path/to/verified/browser-output node --test web/selected-navigation/test.mjs
    python3 web/selected-navigation/browser-run.py /path/to/verified/browser-output /new/output/path <independent-world-digest>

The exact canonical artifact and pin are trusted historical fixture inputs. Browser runner serves bounded resources on loopback, uses normal Firefox configuration and a temporary profile. Arrow keys move, Q/E turn, R resets; buttons exercise same handlers. Bounded CPU perspective depth buffer and Canvas2D display, not WebGL or a GPU engine. Browser qualification script exercises seven states through programmatic DOM events; output is independently checked PNGs and raw report. See ../../evidence/R56B1-QUALIFICATION.md. Production HOLD.

## R56 renderer allocation reduction

The shared CPU perspective renderer now calculates screen bounds directly from three projected vertices and writes precomputed triangle colors into the clamped pixel array, avoiding temporary color arrays on every accepted fragment. Geometry, clipping, tie-breaks, raster work limits and depth arithmetic are unchanged. `allocation-bench.mjs` compares a retained reference renderer to this implementation on a pinned synthetic mesh. See ../../evidence/R56-RENDER-ALLOCATION.md for reproducibility and qualification limits.

## R56 projected vertex reuse

The shared renderer reuses per-frame projected vertices for triangles entirely in front of the near plane. Intersecting triangles retain the existing clipping algorithm. See ../../evidence/R56-RENDER-PROJECTION.md for differential timing, analytical tests and fresh Firefox qualification.
