# R51A — authenticated immutable catalog relocation

From research/offline-r17 on Linux with Node 22, util-linux flock and the existing built projector:

    node --test --test-concurrency=1 web/depth-catalog-authority/test.mjs

Use openCatalogAuthority({catalog,control,minimumGeneration,initialize:true}) to provision an already published R48 catalog with its exact expectedHead and separate locators/keys. Keep the control directory and lock inode permanent, with an independently provisioned control key/stream. Retain the exact generation token separately. summarize() verifies all partitions; query(bounds) retains the original selective query behavior. All operations use a shared cooperative lock.

Stage a separate private destination catalog and all partition directories with the exact original authenticated snapshot. handoff(destination) verifies both snapshots, synchronizes destination files and directories, and publishes one authenticated generation receipt. Reopen the intended destination using the exact successor generation and the original catalog receipt. Retired handles refuse operations; minimumGeneration() reports the latest observed authenticated generation, not a write credential. If publication was interrupted, verify and retain the observed successor before explicit reopen. Do not delete or rewrite control records.

This is immutable relocation, not a partition-head update or cross-partition transaction. No direct legacy API fencing, physical power-loss or distributed lock guarantee. See ../../evidence/R51A-QUALIFICATION.md. Production HOLD.
