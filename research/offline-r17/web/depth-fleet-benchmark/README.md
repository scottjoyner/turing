# R52B — fleet spatial strategy competition

From the research/offline-r17 directory on a compatible Linux Node 22 host, with the existing built depth-chunks projector:

    sh web/depth-fleet-benchmark/run-fleet.sh /path/to/new/private-output-directory

The output directory must not exist. The runner checks available RAM/swap, runs bounded unit tests, executes two fresh synthetic CPU/WASM benchmark processes, verifies the comparison receipt, and generates SHA256SUMS. A nonzero exit means the work unit did not qualify. No Git, network or deployment actions are performed by the runner. Preserve output even on refusal.

The benchmark uses deterministic train and holdout region workloads over independently replayed worlds with 4 and 16 calibrated frames. Query strategies are measured in randomized warmed batches. The candidate cutoff is trained on training timings only. A candidate must beat the fastest fixed holdout strategy by at least 10% in both runs and have a stable nonzero cutoff before even recommending an independent-host repeat. Default remains clip; the runner never promotes. Checkpoint opening comparison is warm OS-cache exact state recovery, not a cold disk or full query-interface comparison.

comparison.json uses turing/fleet-spatial-comparison/v1, containing runtime identity, exact workload heads, state hashes, median samples and decisions, with SHA-256 of the two raw source receipts. Raw receipts retain calibration samples and execution order. Integrity checks are not cryptographic attestations. Fleet Commander can invoke this bounded work unit directly; future graph/collector consumers should retain source revision, module/runtime identity and receipt hashes, and must not infer a deployment permission from PASS. See ../../evidence/R52B-QUALIFICATION.md.
