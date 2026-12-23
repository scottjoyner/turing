import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readSnapshotFromJournal } from './graph-sim-read.js';

const golden = JSON.parse(await readFile(new URL('../fixtures/graph-sim-golden-v1.json', import.meta.url)));

test('reads cross-partition snapshot with explicit completeness', () => {
  const snapshot = {
    schema: 'turing.graph-snapshot-vector.v1',
    network_id: 'turing-devnet',
    tenant_id: 'demo-tenant',
    namespace_id: 'world-context',
    snapshot_id: golden.expected.snapshot_id,
    contract_ref: { registry_id: 'local-test-registry', contract_id: 'world-observation-v1', version: 1, digest_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    partitions: [
      { partition_id: 'p-world-0000', owner_epoch: 1, high_water_sequence: 2, checkpoint_sha256: golden.expected['p-world-0000'].checkpoint_sha256 },
      { partition_id: 'p-world-0001', owner_epoch: 1, high_water_sequence: 1, checkpoint_sha256: golden.expected['p-world-0001'].checkpoint_sha256 },
    ],
    completeness: 'complete',
    created_at_unix_ms: 1797960000000,
  };
  const result = readSnapshotFromJournal(golden.journal, snapshot, ['00000000000000000000000000000001'], { max_hops: 4, max_nodes: 100, max_edges: 100, max_response_bytes: 65536, deadline_ms: 1000 });
  assert.equal(result.completeness, 'complete');
  assert.equal(result.nodes.length, 2);
  assert.equal(result.edges.length, 1);
  assert.equal(result.edges[0].cross_partition, true);
  assert.deepEqual(result.missing_partitions, []);
  assert.deepEqual(result.unknown_nodes, []);
  assert.deepEqual(result.truncation, []);
});

test('partial snapshot reports missing partition explicitly', () => {
  const snapshot = {
    schema: 'turing.graph-snapshot-vector.v1',
    network_id: 'turing-devnet', tenant_id: 'demo-tenant', namespace_id: 'world-context',
    snapshot_id: golden.expected.snapshot_id,
    contract_ref: { registry_id: 'local-test-registry', contract_id: 'world-observation-v1', version: 1, digest_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    partitions: [
      { partition_id: 'p-world-0000', owner_epoch: 1, high_water_sequence: 2, checkpoint_sha256: golden.expected['p-world-0000'].checkpoint_sha256 },
    ],
    completeness: 'partial',
    created_at_unix_ms: 1797960000000,
  };
  const result = readSnapshotFromJournal(golden.journal, snapshot, ['00000000000000000000000000000001'], { max_hops: 4, max_nodes: 100, max_edges: 100, max_response_bytes: 65536, deadline_ms: 1000 });
  assert.equal(result.completeness, 'partial');
  assert.deepEqual(result.missing_partitions, ['p-world-0001']);
  assert.equal(result.nodes.length, 1);
  assert.equal(result.edges.length, 1);
  assert.equal(result.edges[0].cross_partition, true);
  assert.deepEqual(result.unknown_nodes, []);
  assert.throws(() => readSnapshotFromJournal(golden.journal, { ...snapshot, completeness: 'complete' }, [], {}), /complete snapshot omits/);
});

test('max_hops truncation is explicit', () => {
  const snapshot = {
    schema: 'turing.graph-snapshot-vector.v1',
    network_id: 'turing-devnet', tenant_id: 'demo-tenant', namespace_id: 'world-context',
    snapshot_id: golden.expected.snapshot_id,
    contract_ref: { registry_id: 'local-test-registry', contract_id: 'world-observation-v1', version: 1, digest_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    partitions: [
      { partition_id: 'p-world-0000', owner_epoch: 1, high_water_sequence: 2, checkpoint_sha256: golden.expected['p-world-0000'].checkpoint_sha256 },
      { partition_id: 'p-world-0001', owner_epoch: 1, high_water_sequence: 1, checkpoint_sha256: golden.expected['p-world-0001'].checkpoint_sha256 },
    ],
    completeness: 'complete',
    created_at_unix_ms: 1797960000000,
  };
  const result = readSnapshotFromJournal(golden.journal, snapshot, ['00000000000000000000000000000001'], { max_hops: 0, max_nodes: 100, max_edges: 100, max_response_bytes: 65536, deadline_ms: 1000 });
  assert.equal(result.completeness, 'partial');
  assert.equal(result.nodes.length, 1);
  assert.ok(result.truncation.includes('max_hops'));
});

test('unknown root is explicit', () => {
  const snapshot = {
    schema: 'turing.graph-snapshot-vector.v1',
    network_id: 'turing-devnet', tenant_id: 'demo-tenant', namespace_id: 'world-context',
    snapshot_id: golden.expected.snapshot_id,
    contract_ref: { registry_id: 'local-test-registry', contract_id: 'world-observation-v1', version: 1, digest_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    partitions: [
      { partition_id: 'p-world-0000', owner_epoch: 1, high_water_sequence: 2, checkpoint_sha256: golden.expected['p-world-0000'].checkpoint_sha256 },
      { partition_id: 'p-world-0001', owner_epoch: 1, high_water_sequence: 1, checkpoint_sha256: golden.expected['p-world-0001'].checkpoint_sha256 },
    ],
    completeness: 'complete',
    created_at_unix_ms: 1797960000000,
  };
  const result = readSnapshotFromJournal(golden.journal, snapshot, ['000000000000000000000000000000ff'], { max_hops: 4, max_nodes: 100, max_edges: 100, max_response_bytes: 65536, deadline_ms: 1000 });
  assert.equal(result.completeness, 'partial');
  assert.deepEqual(result.unknown_nodes, ['000000000000000000000000000000ff']);
});
