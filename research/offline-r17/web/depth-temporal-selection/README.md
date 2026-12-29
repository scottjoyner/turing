# R55D.2B — authenticated selection

From research/offline-r17 on Linux with Node 22 and existing projector:

    node --test --test-concurrency=1 web/depth-temporal-selection/test.mjs

openSelectionAuthority({control,minimumSelection,initialize,evidenceDir,dir,journal}) uses a distinct private local control directory/key/stream and existing evidence/store configuration. Initialize explicitly on an empty journal. Independently retain the control token after each successful publication. select(input,expectedSelection,expectedFrame) stages exact synthetic evidence and publishes an intent. commit(objectDigest,intent) or explicit recover(objectDigest,intent) refuses any other object, even with identical frame bytes. A complete result advances the control token and records the frame head/state. inspect() verifies control and frame history; pending is not a certified completed selection. No implicit legacy adoption.

All writers must cooperate through this wrapper. No atomic multi-file transaction, distributed lock, physical power-loss or real camera claim. External selection token remains a trust anchor. See ../../evidence/R55D2B-QUALIFICATION.md.
