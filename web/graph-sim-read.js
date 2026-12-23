import { SIM_PARTITIONS } from './graph-sim.js';
import { checkpointSha256 } from './graph-sim-hash.js';

function partitionViewAt(events, partitionId, sequence) {
  const nodes = new Map();
  const edges = new Map();
  const filtered = events.filter((e) => e.record === 'event' && e.event.envelope.partition_id === partitionId).slice(0, sequence);
  for (const entry of filtered) {
    const seq = entry.event.envelope.sequence;
    const m = entry.event.mutation;
    if (m.kind === 'put_node') {
      nodes.set(m.node_id, { node_id: m.node_id, partition_id: partitionId, partition_key: m.partition_key, payload_sha256: m.payload_sha256, sequence: seq });
    } else if (m.kind === 'put_edge') {
      edges.set(m.edge_id, { edge_id: m.edge_id, home_partition: partitionId, edge_key: m.edge_key, from_node: m.from_node, to_node: m.to_node, cross_partition: m.cross_partition ?? false, payload_sha256: m.payload_sha256, sequence: seq });
    }
  }
  return { nodes, edges };
}

export function readSnapshotFromJournal(journal, snapshot, roots, budgets) {
  const events = journal;
  const snapIds = new Set(snapshot.partitions.map((p) => p.partition_id));
  const nodesById = new Map();
  const edgesById = new Map();
  const missing = new Set(SIM_PARTITIONS.filter((id) => !snapIds.has(id)));
  if (snapshot.completeness === 'complete' && missing.size) throw new Error('complete snapshot omits a local partition');
  const locations = new Map();
  for (const entry of events) {
    if (entry.record === 'event' && entry.event.mutation.kind === 'put_node') locations.set(entry.event.mutation.node_id, entry.event.envelope.partition_id);
  }
  const markAbsent = (id) => {
    const partition = locations.get(id);
    if (partition && !snapIds.has(partition)) missing.add(partition);
    else unknown.add(id);
  };
  const unknown = new Set();
  const truncation = new Set();

  for (const wm of snapshot.partitions) {
    const cp = checkpointSha256(journal, wm.partition_id, wm.owner_epoch, wm.high_water_sequence);
    if (cp !== wm.checkpoint_sha256) throw new Error(`snapshot checkpoint divergence for partition ${wm.partition_id}`);
    const view = partitionViewAt(events, wm.partition_id, wm.high_water_sequence);
    for (const [k, v] of view.nodes) nodesById.set(k, v);
    for (const [k, v] of view.edges) edgesById.set(k, v);
  }

  // mark cross_partition from node locations
  for (const edge of edgesById.values()) {
    const from = locations.get(edge.from_node);
    const to = locations.get(edge.to_node);
    edge.cross_partition = Boolean(from && to && from !== to);
  }

  const incident = new Map();
  for (const [edgeId, edge] of edgesById) {
    if (!incident.has(edge.from_node)) incident.set(edge.from_node, new Set());
    if (!incident.has(edge.to_node)) incident.set(edge.to_node, new Set());
    incident.get(edge.from_node).add(edgeId);
    incident.get(edge.to_node).add(edgeId);
  }

  const visitedNodes = new Map();
  const visitedEdges = new Map();
  const queue = [];
  let workMs = 0;
  let estBytes = 0;
  for (const root of [...new Set(roots)].sort()) {
    if (nodesById.has(root)) queue.push([root, 0]);
    else markAbsent(root);
  }

  while (queue.length) {
    const [nodeId, depth] = queue.shift();
    if (visitedNodes.has(nodeId)) continue;
    if (workMs >= budgets.deadline_ms) { truncation.add('deadline_ms'); break; }
    workMs += 1;
    if (visitedNodes.size >= budgets.max_nodes) { truncation.add('max_nodes'); break; }
    const node = nodesById.get(nodeId);
    if (!node) continue;
    const nodeView = { node_id: node.node_id, partition_id: node.partition_id, partition_key: node.partition_key, payload_sha256: node.payload_sha256 };
    const nodeBytes = Buffer.byteLength(JSON.stringify(nodeView));
    if (estBytes + nodeBytes > budgets.max_response_bytes) { truncation.add('max_response_bytes'); break; }
    estBytes += nodeBytes;
    visitedNodes.set(nodeId, nodeView);

    const edgeIds = incident.get(nodeId);
    if (!edgeIds) continue;
    if (depth >= budgets.max_hops) {
      for (const edgeId of edgeIds) if (!visitedEdges.has(edgeId)) truncation.add('max_hops');
      continue;
    }
    for (const edgeId of [...edgeIds].sort()) {
      if (visitedEdges.has(edgeId)) continue;
      if (visitedEdges.size >= budgets.max_edges) { truncation.add('max_edges'); break; }
      const edge = edgesById.get(edgeId);
      if (!edge) continue;
      const neighbor = edge.from_node === nodeId ? edge.to_node : edge.to_node === nodeId ? edge.from_node : null;
      if (!neighbor) continue;
      const edgeView = { edge_id: edge.edge_id, home_partition: edge.home_partition, edge_key: edge.edge_key, from_node: edge.from_node, to_node: edge.to_node, cross_partition: edge.cross_partition, payload_sha256: edge.payload_sha256 };
      const edgeBytes = Buffer.byteLength(JSON.stringify(edgeView));
      if (estBytes + edgeBytes > budgets.max_response_bytes) { truncation.add('max_response_bytes'); break; }
      estBytes += edgeBytes;
      visitedEdges.set(edgeId, edgeView);
      if (!visitedNodes.has(neighbor) && nodesById.has(neighbor) && !queue.some(([q]) => q === neighbor)) queue.push([neighbor, depth + 1]);
      else if (!nodesById.has(neighbor)) markAbsent(neighbor);
    }
  }

  const completeness = (snapshot.completeness === 'complete' && missing.size === 0 && unknown.size === 0 && truncation.size === 0) ? 'complete' : 'partial';
  return {
    schema: 'turing.graph-sim-query.v1',
    snapshot_id: snapshot.snapshot_id,
    completeness,
    nodes: [...visitedNodes.values()],
    edges: [...visitedEdges.values()],
    partitions: snapshot.partitions.map((p) => ({ partition_id: p.partition_id, owner_epoch: p.owner_epoch, high_water_sequence: p.high_water_sequence, checkpoint_sha256: p.checkpoint_sha256 })),
    missing_partitions: [...missing],
    unknown_nodes: [...unknown],
    truncation: [...truncation],
    estimated_response_bytes: estBytes,
  };
}
