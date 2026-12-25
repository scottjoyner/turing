# R41 — monotonic authority for authenticated chunk journals

From research/offline-r17:

    sh web/depth-chunks/build.sh
    node --test --test-concurrency=1 web/depth-chunk-authority/test.mjs web/depth-chunk-lifecycle/test.mjs

Supply openAuthority({journal,authority,minimumHead,initialize}) with the existing R39 journal config, a distinct private authority directory outside the journal directory, a separate HMAC key and stream, and an externally retained trusted minimum journal head. Use initialize:true only with a new empty journal and genesis floor. Never automatically recreate a missing authority. A key object identity check does not prove independent key material; provision independent secrets.

Receipt records bind journal stream, projector module hash, maximum occupied chunks and journal head under a separate HMAC domain. Each append validates the current receipt chain and expected head, publishes the R39 journal transaction, then publishes a synchronized no-overwrite authority receipt. The operation acknowledges only after both publication steps return. A verified successor left by interruption must be explicitly adopted. An in-memory floor advances on authenticated authority loads, including stale-CAS refusals. Persist minimumHead() outside both stores before reopening; simultaneous rollback of journal and authority cannot otherwise be detected.

For a quiescent offline handoff, use R40A audit and R40B compact with the exact acknowledged head. Open a new authority instance using the verified compacted directory, unchanged stream/module/budget, existing authority directory and trusted minimum. The tested handoff preserves original bytes, then appends only to the copy; the stale original can no longer recover against the advanced authority. No automatic switching, directory fencing or online writer lock. Quiesce and retire old writers before enabling the new instance. Never delete source based solely on this report.

Local POSIX filesystem, cooperating writers and trusted directories only. No hardware-backed counter, protection against directory replacement, independently guaranteed key storage, already-populated journal bootstrap, physical power-loss certification or production admission. The bounded authority inventory permits at most 256 directory entries, 17 receipts and 2048 bytes per receipt; abandoned temporary files require separate offline maintenance. Prior journal still full-replays. Test keys are public fixtures. Production HOLD.
