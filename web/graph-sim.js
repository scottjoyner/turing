// Deterministic two-partition placement helper (parity with Rust graph_sim).
export const PLACEMENT_VERSION = 1;
export const SIM_PARTITIONS = ['p-world-0000', 'p-world-0001'];

function fnv1a64(bytes) {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x00000100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (const b of bytes) {
    hash ^= BigInt(b);
    hash = (hash * prime) & mask;
  }
  return hash;
}

export function placementPartition(placementVersion, partitionKey) {
  if (placementVersion !== PLACEMENT_VERSION) throw new Error('unsupported placement version');
  if (typeof partitionKey !== 'string' || partitionKey.length === 0 || partitionKey.length > 128 || /[\x00-\x1f\x7f]/.test(partitionKey)) {
    throw new Error('partition key is empty, too long or contains control characters');
  }
  const bytes = new TextEncoder().encode(partitionKey);
  const hash = fnv1a64(bytes);
  return SIM_PARTITIONS[Number(hash % BigInt(SIM_PARTITIONS.length))];
}
