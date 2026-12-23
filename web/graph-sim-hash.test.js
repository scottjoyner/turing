import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkpointSha256, snapshotId } from './graph-sim-hash.js';

const golden = JSON.parse(await readFile(new URL('../fixtures/graph-sim-golden-v1.json', import.meta.url)));

test('checkpoint and snapshot hashes match Rust golden vectors', () => {
  const cp0 = checkpointSha256(golden.journal, 'p-world-0000', 1, 2);
  const cp1 = checkpointSha256(golden.journal, 'p-world-0001', 1, 1);
  assert.equal(cp0, golden.expected['p-world-0000'].checkpoint_sha256);
  assert.equal(cp1, golden.expected['p-world-0001'].checkpoint_sha256);

  const id = snapshotId({
    networkId: 'turing-devnet',
    tenantId: 'demo-tenant',
    namespaceId: 'world-context',
    completeness: 'complete',
    partitions: [
      { partition_id: 'p-world-0000', owner_epoch: 1, high_water_sequence: 2, checkpoint_sha256: cp0 },
      { partition_id: 'p-world-0001', owner_epoch: 1, high_water_sequence: 1, checkpoint_sha256: cp1 },
    ],
  });
  assert.equal(id, golden.expected.snapshot_id);
});
