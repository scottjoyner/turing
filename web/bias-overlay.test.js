import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { selectBiasOverlay, renderBiasOverlay } from './bias-overlay.js';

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

test('drops expired records', () => {
  const expiredNow = 1_798_761_600_000 + (2_592_000 * 1000) + 1;
  const selected = selectBiasOverlay(overlay, 'host:x1-370/build', expiredNow, 10);
  assert.deepEqual(selected, []);
});
