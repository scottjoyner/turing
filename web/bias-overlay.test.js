import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { selectBiasOverlay, renderBiasOverlay, applyBiasEvidence } from './bias-overlay.js';

const overlay = JSON.parse(await readFile(new URL('../fixtures/bias-overlay-v1.json', import.meta.url)));

test('selects active records by scope and decay', () => {
  const now = 1_798_761_700_000; // 100s after generation
  const selected = selectBiasOverlay(overlay, 'host:x1-370/build', now, 10);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].bias_id, 'b-0042');

  const rendered = renderBiasOverlay(overlay, 'host:x1-370/build', now, 10);
  assert.match(rendered, /Current Bias Overlay/);
  assert.match(rendered, /b-0042/);
  assert.doesNotMatch(rendered, /b-0051/);
});

test('applies confirm/contradict as self-correction', () => {
  let record = structuredClone(overlay.records[0]);
  const confirmed = applyBiasEvidence(record, { observed_at_unix_ms: 1_798_761_700_000, source: 'test', outcome: 'confirm', note: 'worked' }, 1_798_761_700_000);
  assert.ok(confirmed.confidence >= record.confidence);
  assert.equal(confirmed.support_count, record.support_count + 1);
  let corrected = structuredClone(confirmed);
  const contradict = { observed_at_unix_ms: 1_798_761_800_000, source: 'test', outcome: 'contradict', note: 'failed' };
  for (let i = 0; i < 4; i++) corrected = applyBiasEvidence(corrected, contradict, 1_798_761_800_000);
  assert.ok(corrected.confidence < confirmed.confidence);
  assert.equal(corrected.status, 'superseded');
});

test('drops expired records', () => {
  const expiredNow = 1_798_761_600_000 + (2_592_000 * 1000) + 1;
  const selected = selectBiasOverlay(overlay, 'host:x1-370/build', expiredNow, 10);
  assert.deepEqual(selected, []);
});
