# R56A.1 — portable selected geometry and browser qualification pilot

From research/offline-r17, Node 22, existing projector, synthetic fixtures only:

    TURING_R56_FIXTURE=/unique/local/path/fixture.json node --test --test-concurrency=1 web/depth-browser-artifact/test.mjs web/depth-selected-geometry/test.mjs

Use a new fixture path; retain the receipt pin emitted by the authority-admitted export separately. packGeometry expects an already admitted mesh; parseGeometry takes exact payload, receipt, externally retained receipt digest and expected selection/frame/catalog/state/object identity. TURMSH01 is bounded little-endian typed geometry, not proof of original source or automatic current-head lookup.

On an approved sandbox-enabled browser host:

    python3 web/depth-browser-artifact/browser-run.py --chromium /approved/browser/executable --fixture /unique/local/path/fixture.json --receipt-pin <independently-retained-pin>

The runner uses loopback and serves only synthetic fixture resources; it does not disable the sandbox. The WebGL2 pilot checks a top-down orthographic silhouette with independent expected pixels. Current fleet browser launch BLOCKED (no usable sandbox); do not bypass policy. No actual render or GPU performance qualification yet. See ../../evidence/R56A1-QUALIFICATION.md.
