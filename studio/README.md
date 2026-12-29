# Turing Studio — DAW-001

## Product architecture
Turing is the shared browser-native Rust/WASM computational substrate. Turing Game Engine and Turing Studio are independent product layers; future applications consume versioned kernel interfaces instead of maintaining divergent copies. This research branch begins Studio as a separate module. A sibling repository can be created when repository creation access is available; keep upstream lineage and common interfaces. No private media or lyrics belong in public source control.

## Initial vertical slice
An offline, deterministic stereo clip-replacement kernel uses integer sample-frame positions, validates edits before changing caller-owned output, and preserves all samples outside the edit. The renderer has no dynamic allocation in its own implementation. Run the included synthetic tests with `rustc --edition=2021 --test studio/daw_core.rs -o /tmp/turing-daw-tests && /tmp/turing-daw-tests`. This is not yet an AudioWorklet or DAW application.

## Roadmap
1. Immutable content-addressed assets and edit decision lists: sample clock, track/clip IDs, explicit source and destination ranges, fades, gains, revisions and hashes.
2. Bounded block mixer, prepared clip interval index, fixed buffers, deterministic automation, offline and native equivalence; no locks, I/O or allocation in the real-time callback.
3. WASM AudioWorklet transport, negotiated block size and sample rate, bounded ring buffers; browser-safe fallback without shared memory.
4. WebGPU waveform tiles with multiresolution min/max summaries, multitrack timeline, split/trim/slip, mixer, MIDI piano roll, recording and effects. Soundtrap is a functional comparison, not a UI clone.
5. AI-assisted production: ASR timing proposals, stem separation, authorized vocal replacement, independent review, nondestructive assembly and WAV/MP3 exports. Never silently replace clips.
6. Integrate SensorGraph durable project revisions, Magnitude dependency and render-cache planning, Strata bounded offline jobs and Media Command media provenance. Network and inference never enter audio callbacks.

## Qualification targets (not measured)
At 48 kHz / 128 frames, the block deadline is 2.667 ms. Target p99 DSP under half the deadline, zero deadline misses in a 30-minute run, 100 tracks on specified test hardware, and sample-exact unchanged-region comparisons. Measure browser scheduling, CPU/GPU, memory, cold/warm cache and native/WASM parity separately. Preserve private production artifacts outside public Git; local-first qualification and [skip ci] for research commits.
