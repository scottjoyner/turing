# R50C — full-capacity and process-crash handoff qualification

From research/offline-r17 on Linux with Node 22, util-linux flock and the existing built projector:

    node --test --test-concurrency=1 web/depth-large-fence/generation-capacity.test.mjs

The test uses temporary private fixture directories and deterministic synthetic frames. It exercises four handoffs over sixteen frames, full 128-chunk capacity, byte-identical destination checkpoint recovery, retained retired stores and explicit capacity refusal. The companion generation-crash.mjs is a dedicated test child, not a deployment tool. It pauses at a requested generation publication boundary; the test terminates only that child with SIGKILL and validates the exact recovery/adoption contract. No production services or user data are modified. These are process-crash experiments, not physical power-loss tests.

See ../../evidence/R50C-QUALIFICATION.md. Production HOLD.
