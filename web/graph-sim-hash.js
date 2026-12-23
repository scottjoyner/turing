import { createHash } from 'node:crypto';

function u64be(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}

function hashField(hasher, bytes) {
  hasher.update(u64be(bytes.length));
  hasher.update(bytes);
}

function sha256Hex(parts) {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('hex');
}

export function checkpointSha256(journalEvents, partitionId, ownerEpoch, sequence) {
  const events = journalEvents.filter((e) => e.record === 'event' && e.event.envelope.partition_id === partitionId);
  if (sequence > events.length) throw new Error('checkpoint sequence exceeds local high water');
  const parts = [Buffer.from('turing.graph-sim-checkpoint.v1\n')];
  const pushField = (buf) => { parts.push(u64be(buf.length)); parts.push(buf); };
  pushField(Buffer.from(partitionId));
  parts.push(u64be(ownerEpoch));
  parts.push(u64be(sequence));
  for (const event of events.slice(0, sequence)) {
    pushField(Buffer.from(JSON.stringify(event.event)));
  }
  return sha256Hex(parts);
}

export function snapshotFromJournal(journalEvents, { networkId, tenantId, namespaceId, completeness, createdAtUnixMs, contractRef }) {
  const partitionIds = [...new Set(journalEvents.filter((e) => e.record === 'event').map((e) => e.event.envelope.partition_id))].sort();
  const partitions = partitionIds.map((partitionId) => {
    const events = journalEvents.filter((e) => e.record === 'event' && e.event.envelope.partition_id === partitionId);
    const ownerEpoch = events.length ? events[events.length - 1].event.envelope.partition_epoch : 1;
    const highWaterSequence = events.length;
    const checkpoint_sha256 = checkpointSha256(journalEvents, partitionId, ownerEpoch, highWaterSequence);
    return { partition_id: partitionId, owner_epoch: ownerEpoch, high_water_sequence: highWaterSequence, checkpoint_sha256 };
  });
  return {
    schema: 'turing.graph-snapshot-vector.v1',
    network_id: networkId,
    tenant_id: tenantId,
    namespace_id: namespaceId,
    snapshot_id: snapshotId({ networkId, tenantId, namespaceId, completeness, partitions }),
    contract_ref: contractRef,
    partitions,
    completeness,
    created_at_unix_ms: createdAtUnixMs,
  };
}

export function snapshotId({ networkId, tenantId, namespaceId, completeness, partitions }) {
  const parts = [Buffer.from('turing.graph-sim-snapshot.v1\n')];
  const pushField = (buf) => { parts.push(u64be(buf.length)); parts.push(buf); };
  pushField(Buffer.from(networkId));
  pushField(Buffer.from(tenantId));
  pushField(Buffer.from(namespaceId));
  pushField(Buffer.from(completeness));
  for (const p of partitions) {
    pushField(Buffer.from(p.partition_id));
    parts.push(u64be(p.owner_epoch));
    parts.push(u64be(p.high_water_sequence));
    pushField(Buffer.from(p.checkpoint_sha256));
  }
  return sha256Hex(parts).slice(0, 32);
}
