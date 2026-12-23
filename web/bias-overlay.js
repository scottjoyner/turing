const MAX_ID = 128;

export function effectiveConfidence(record, nowUnixMs) {
  const c = record?.confidence;
  if (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 1) return null;
  const ttl = record.ttl_seconds ?? 0;
  if (!Number.isInteger(ttl) || ttl < 0) return null;
  if (ttl === 0) return c;
  const anchor = Math.max(record.last_confirmed_at_unix_ms ?? 0, record.last_contradicted_at_unix_ms ?? 0);
  const ageMs = Math.max(0, nowUnixMs - anchor);
  const ttlMs = ttl * 1000;
  if (ageMs >= ttlMs) return null;
  const decay = 1 - (ageMs / ttlMs);
  return Math.max(0, Math.min(1, c * decay));
}

function matchesScope(record, scope) {
  if (!scope) return true;
  const rs = record.scope ?? '';
  return rs === scope || scope.startsWith(rs) || rs.startsWith(scope);
}

export function selectBiasOverlay(overlay, scope, nowUnixMs, limit) {
  return (overlay.records ?? [])
    .filter((r) => r.status === 'active')
    .filter((r) => matchesScope(r, scope))
    .map((r) => ({ record: r, score: effectiveConfidence(r, nowUnixMs) }))
    .filter((x) => typeof x.score === 'number' && x.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ac = a.record.last_confirmed_at_unix_ms ?? 0;
      const bc = b.record.last_confirmed_at_unix_ms ?? 0;
      if (bc !== ac) return bc - ac;
      return String(a.record.bias_id).localeCompare(String(b.record.bias_id));
    })
    .slice(0, limit)
    .map((x) => x.record);
}

export function applyBiasEvidence(record, evidence, nowUnixMs) {
  const next = structuredClone(record);
  next.evidence = [...(next.evidence ?? []), evidence];
  if (next.evidence.length > 16) next.evidence = next.evidence.slice(next.evidence.length - 16);
  if (evidence.outcome === 'confirm') {
    next.support_count = (next.support_count ?? 0) + 1;
    next.last_confirmed_at_unix_ms = nowUnixMs;
    next.confidence = Math.max(0, Math.min(1, next.confidence + (1 - next.confidence) * 0.1));
    if (next.status === 'expired') next.status = 'active';
  } else if (evidence.outcome === 'contradict') {
    next.contradict_count = (next.contradict_count ?? 0) + 1;
    next.last_contradicted_at_unix_ms = nowUnixMs;
    next.confidence = Math.max(0, Math.min(1, next.confidence * 0.5));
    if (next.confidence < 0.25) next.status = 'superseded';
  }
  return next;
}

export function applyBiasEvidenceStream(record, events) {
  let next = record;
  for (const [evidence, nowUnixMs] of events) next = applyBiasEvidence(next, evidence, nowUnixMs);
  return next;
}

export function renderBiasOverlay(overlay, scope, nowUnixMs, limit) {
  const selected = selectBiasOverlay(overlay, scope, nowUnixMs, limit);
  let out = '## Current Bias Overlay (advisory; verify before destructive use)\n';
  if (selected.length === 0) return out + '- (no active bias records for scope)\n';
  for (const record of selected) {
    const score = effectiveConfidence(record, nowUnixMs) ?? 0;
    out += `- [${record.bias_id} conf=${score.toFixed(2)} scope=${record.scope}] ${record.claim}\n`;
    if (record.supersedes) out += `  supersedes: ${record.supersedes}\n`;
  }
  return out;
}
