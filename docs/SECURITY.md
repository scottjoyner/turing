# Security and trust boundaries

- Default deny: WASM modules receive no filesystem, network, device or mutation capability unless explicitly granted.
- Validate manifests, schema versions, asset references, lengths, numeric ranges and resource budgets before allocation or execution.
- Bound task queues, memory, cache residency, deadlines and cancellation latency.
- Agent/LLM output is untrusted proposal data. Validate schema, snapshot freshness, permissions and deterministic preconditions outside the model.
- SensorGraph retrieval is context, not authorization, freshness proof or capacity admission.
- Preserve original footage read-only. Derived assets include source hashes, calibration metadata, software/model versions and confidence.
- Do not publish personal footage without rights and privacy review. Define face/plate handling before external distribution.
- No hidden downloads. Model weights and world assets are separately consented, hash-verified and resumable.
- Browser cache is disposable. Persistent commits require explicit, auditable host operations.
