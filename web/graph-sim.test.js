import test from 'node:test';
import assert from 'node:assert/strict';
import { placementPartition, PLACEMENT_VERSION, SIM_PARTITIONS } from './graph-sim.js';

function keyFor(target, prefix) {
  for (let i = 0; i < 1000; i++) {
    const key = `${prefix}-${i}`;
    if (placementPartition(PLACEMENT_VERSION, key) === target) return key;
  }
  throw new Error('no key');
}

test('placement is deterministic and versioned', () => {
  assert.equal(placementPartition(1, 'node-a-0'), placementPartition(1, 'node-a-0'));
  assert.equal(placementPartition(1, keyFor(SIM_PARTITIONS[0], 'k')), SIM_PARTITIONS[0]);
  assert.equal(placementPartition(1, keyFor(SIM_PARTITIONS[1], 'k')), SIM_PARTITIONS[1]);
  assert.throws(() => placementPartition(2, 'key'));
  assert.throws(() => placementPartition(1, ''));
});
