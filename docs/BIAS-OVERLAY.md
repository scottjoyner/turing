# Bias overlay — cache-stable, self-correcting working knowledge

Status: design direction (2026-12-22). Not implemented.

## Problem

Long OpenCode/agent sessions benefit from exact-prefix KV cache reuse: when the
conversation prefix is unchanged, the serving stack can reuse prompt state. But
agent "bias" (working assumptions: which service is authoritative, what path is
safe, which model/backend is healthy, which fix pattern worked) goes stale.

Updating bias by rewriting the system prompt or early session messages busts the
cache prefix. Leaving stale bias in place causes repeated mistakes.

## Direction

Separate **stable prefix** from **mutable bias overlay**.

- **Stable prefix (cacheable):** system/tool contract, project instructions,
  code/docs loaded early, prior conversation turns. Do not mutate in place.
- **Bias overlay (mutable, late-bound):** a small versioned set of bias records
  selected for the current turn and appended as the latest message/context block.
  Because it is appended at the end, the prior prefix remains an exact
  continuation and can reuse KV cache.
- **Correction, not rewrite:** outdated bias is superseded by a newer record or a
  correction event. Old records remain auditable; they are not silently edited
  out of prior turns.

## Bias record

A bias record is a claim with evidence and lifecycle:

- `bias_id` stable identifier
- `subject` what the bias is about (host, path, service, model, workflow)
- `claim` the working assumption
- `scope` where it applies
- `confidence` 0..1, derived from evidence
- `status` active | superseded | retracted | expired
- `evidence` observations (timestamp, source, outcome)
- `support_count` / `contradict_count`
- `last_confirmed_at` / `last_contradicted_at`
- `ttl_seconds` or decay policy
- `supersedes` previous bias id when corrected

## Self-correction

Bias updates are evidence-driven:

1. **Confirm** — observation matches claim (test pass, live check, user confirms,
   successful use). Increase confidence slightly; refresh `last_confirmed_at`.
2. **Contradict** — observation conflicts (failure, user correction, fresher
   authoritative evidence). Decrease confidence, increment contradict count,
   emit a superseding record with the corrected claim and evidence.
3. **Decay** — confidence decays with age; expired/low-confidence records are
   omitted from overlay selection but retained in the ledger.
4. **Selection** — choose top-K relevant, non-expired, non-retracted records by
   scope match, confidence and recency. Render as a compact overlay:

```text
## Current Bias Overlay (verify before destructive use)
- [b-42 conf=0.86] x1-370 /tmp is tmpfs; use SSD scratch wrapper for builds.
  evidence: local check 2026-12-22, confirmed by successful build.
- [b-51 conf=0.71 supersedes b-39] Turing graph sim is local-only; no network/ledger.
  evidence: code+tests 2026-12-22.
```

## Cache behavior

- Same session + appended overlay/message = exact continuation => cache reuse.
- Overlay changes only the tail of the prompt, so the stable prefix is reusable.
- Periodic compaction/checkpointing may intentionally trade one cache miss for a
  smaller prompt; do it at explicit boundaries.
- Do not splice updated facts into old turns; append corrections.

## Evidence event log (JSONL)

Append-only, one event per line (cache-safe; no prefix rewrite):

```json
{"ts_ms":1798761600000,"bias_id":"b-0042","outcome":"confirm","source":"test","note":"build passed"}
{"ts_ms":1798761700000,"bias_id":"b-0042","outcome":"contradict","source":"user","note":"path changed"}
```

Reducers (`apply_evidence` / `applyBiasEvidence`) fold events into current record state.

## Safety

- Bias is advisory working knowledge, not authority.
- Destructive/path/custody claims still require live admission checks.
- Every bias carries evidence timestamps and scope; stale bias must be labeled.
- Corrections are append-only ledger events; no silent history rewrite.

## Turing mapping

This fits Turing's AgentContext direction: deterministic, evidence-aware context
packages. A bias overlay can be a versioned artifact referenced by AgentContext,
with provenance and confidence, while SensorGraph/Magnitude remain authoritative
for graph/evidence verification.

`schemas/agent-context-v1.schema.json` sketches this boundary: `stable_prefix_digest_sha256`
marks the cache-stable prefix, while `bias_overlay_ref` points to a late-bound
`turing.bias-overlay.v1` artifact by id+digest. The overlay can change without
rewriting the stable prefix; the context record makes that boundary explicit.
