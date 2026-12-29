# R56A — portable selected geometry and browser qualification
From research/offline-r17 with Node 22, existing projector, Python 3/Pillow and /usr/local/bin/firefox:
    mkdir -p browser-output
    node web/selected-browser/generate.mjs browser-output
    python3 web/selected-browser/browser-run.py browser-output
The generator uses the actual canonical selection authority and opt-in mesh reuse, exact current receipt pins, and an independent analytic surface oracle. The exported TURMESH1 typed artifact is a detached historical snapshot, not an authority or live freshness claim. Independently retain exact digest and receipt tuple, verify on every decode. Browser runner serves only the fixture files on loopback and uses normal headless Firefox flags, then independently checks saved PNG cell samples. Canvas2D orthographic projection, not WebGL or navigation. See evidence/R56A-QUALIFICATION.md.

Convergence: authority.meshArtifact is the common export API. The optional WebGL2 top-down consumer in webgl.mjs accepts the same canonical pinned artifact; the earlier TURMSH01 pilot is a distinct experimental format and is not a default transport. Canvas2D remains the qualified baseline. WebGL2 execution requires separate qualification.
