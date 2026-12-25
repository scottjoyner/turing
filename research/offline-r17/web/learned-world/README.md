# R28–R29: learned inference to spatial graph and verified receipts

Additive local reference integration. The trained R26–R27 decoder emits three tokens; a fixed bounded policy maps those outputs into a WASM matrix multiplication/addition graph, three synthetic depth observations, occupied voxels, extracted exposed faces, and a perspective-rendered 128x128 RGBA frame. The model learns periodic symbol copying, not scene semantics. This is an integration of trained inference with spatial primitives, not footage reconstruction.

Build in research/offline-r17 using Node 22 and WASM-capable clang/wasm-ld:

    python web/learned-wide/train.py --steps 1000 --seed 26
    sh web/transformer-adaptive/build.sh
    for d in learned-wide tokenizer graph affine poc012 poc013; do sh web/$d/build.sh; done
    node web/learned-wide/qualify.mjs
    node --test web/learned-world/test.mjs

Alternatively use the exact local R28–R29 archive with its preserved trained weights, checkpoint, vocabulary, compiled modules, manifests and SHA256SUMS. Training is unnecessary for that exact build. The test locally derives the spatial manifest pin from admitted compiled artifacts; external trusted pins must be used for real deployment. The model and geometry modules are trusted binaries, not untrusted sandboxed plugins.

world.mjs returns copied arrays and frame bytes plus their digest receipt. audit.mjs independently validates the fixed spatial mapping, occupancy and exposed surfaces, bounds the raster report, and verifies all receipt digests. It cannot prove execution provenance or correct rasterization from hashes alone. The bounded single-process CAS ledger authenticates accepted receipts with caller-owned HMAC keys and a separately trusted head. No persistence, global exactly-once delivery or distributed consensus is implemented. Ephemeral test keys are not preserved.

See ../../evidence/R28-R29-QUALIFICATION.md and ../../evidence/R28-R29-WORLD-TESTS.txt. No Actions requested; production HOLD.
