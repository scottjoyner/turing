# R50A — local lifecycle gate

Run on Linux with Node 22 and trusted util-linux flock. From research/offline-r17 build the original projector using sh web/depth-chunks/build.sh if needed, then execute:

    node --test --test-concurrency=1 web/depth-large-lifecycle/gate.test.mjs web/depth-large-checkpoint-store/store.test.mjs web/depth-large-checkpoint-store/integration.test.mjs

openLifecycleGate({dir,journalDir,checkpointDir,initialize:true}) explicitly creates the permanent lock and immutable binding in a separate private control directory. Reopen with initialize omitted. All three directories must be separate and nonnested. The binding records local canonical paths, directory device/inode identities and the lock inode. It is a trusted local configuration record, not an authenticated generation receipt.

Use gate.run(async()=>{ ... }) around the entire cooperative lifecycle operation. Await every operation inside the callback; do not launch detached work. The nonblocking Linux advisory lock is held over asynchronous work until return, throw or process exit. No waiting or automatic rebinding. Never replace or delete the control directory, binding or lock. Do not use different control directories for the same storage pair. Direct journal/store users are not constrained by this gate. Initial publication is not an atomic journal/checkpoint commit. The original trusted journal head still governs recovery.

This candidate qualifies a prerequisite to generation fencing on the original R48B journal and R49A checkpoint store. It does not automatically wrap the R49B checkpoint-assisted adapter, authorize generation changes, protect against malicious control modifications, or certify cross-host or physical power-loss behavior. See ../../evidence/R50A-QUALIFICATION.md. Production HOLD.
