# TURING-BLOOD-001D — experimental residency kernel

Research only. The prior local bundle passed 642 host-model cases over 1–32 partitions; native Blood qualification was pending. This source-only publication uses the actual canonical Turing module on parent a3a4fb81da0811224dc9e942848a758471be1aaf (spatial-partitions.js blob 7e7d70e80df4cce4b33663a682af683d18e0aa10), not a copied oracle. It retains the candidate Blood definitions and fixture generator. Large generated cases and test files are regenerated rather than committed.

From this directory run `node qualify.mjs`, then `python3 generate.py`; run Blood 0.0.26 offline tests from project using a disposable store. The default suite samples 66 cases. Generation modifies the tracked small smoke-test file; run in a disposable checkout.

The candidate uses quarter-grid coordinates and host-assigned lexical ranks. Pairwise rank/prefix computation is O(N²); no speed claim relative to the canonical sorting algorithm. No live authority, wire verification, browser or WASM integration. Production remains on HOLD. Next: compact aggregate ABI, native/WASM parity, advisory shadow integration. Keep canonical validation and execution authority unchanged.
