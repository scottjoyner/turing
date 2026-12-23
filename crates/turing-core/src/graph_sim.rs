//! Deterministic two-partition local graph simulation.
//!
//! This is a local protocol testbed for fencing, per-partition event sequences,
//! causal parents, cross-partition edge records, snapshot vectors, bounded
//! federated reads and restart recovery. It is not a network service, consensus
//! engine, durable production store or cryptographic authentication layer.
//! Payloads are opaque digests and event signatures are shape-validated only.

use crate::graph::{
    valid_event_type, valid_hex_128, valid_scope_id, GraphContractRefV1, GraphEventEnvelopeV1,
    GraphPartitionWatermarkV1, GraphQueryBudgetsV1, GraphSnapshotVectorV1,
};
use crate::{parse_strict_json, valid_sha256};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

pub const PLACEMENT_VERSION: u8 = 1;
pub const SIM_PARTITIONS: [&str; 2] = ["p-world-0000", "p-world-0001"];
pub const JOURNAL_SCHEMA: &str = "turing.graph-sim-journal.v1";
pub const QUERY_SCHEMA: &str = "turing.graph-sim-query.v1";
pub const EVENT_NODE_PUT: &str = "world.node.put";
pub const EVENT_EDGE_PUT: &str = "world.edge.put";
const MAX_PARTITION_KEY_BYTES: usize = 128;
const MAX_JOURNAL_LINE_BYTES: usize = 64 * 1024;

/// Stable, versioned placement function. This is a deterministic placement
/// helper, not a cryptographic hash.
pub fn placement_partition(
    placement_version: u8,
    partition_key: &str,
) -> Result<&'static str, String> {
    if placement_version != PLACEMENT_VERSION {
        return Err("unsupported placement version".into());
    }
    if !valid_partition_key(partition_key) {
        return Err("partition key is empty, too long or contains control characters".into());
    }
    let hash = fnv1a64(partition_key.as_bytes());
    Ok(SIM_PARTITIONS[(hash % SIM_PARTITIONS.len() as u64) as usize])
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn valid_partition_key(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_PARTITION_KEY_BYTES
        && !value.chars().any(char::is_control)
}

fn hex_digest(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn hash_field(hasher: &mut Sha256, bytes: &[u8]) {
    hasher.update((bytes.len() as u64).to_be_bytes());
    hasher.update(bytes);
}

/// Local mutation payload carried alongside a versioned graph event envelope.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum SimMutation {
    PutNode {
        node_id: String,
        partition_key: String,
        payload_sha256: String,
    },
    PutEdge {
        edge_id: String,
        edge_key: String,
        from_node: String,
        to_node: String,
        payload_sha256: String,
    },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PartitionEvent {
    pub envelope: GraphEventEnvelopeV1,
    pub mutation: SimMutation,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct SimNodeRecord {
    pub node_id: String,
    pub partition_id: String,
    pub partition_key: String,
    pub payload_sha256: String,
    pub sequence: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct SimEdgeRecord {
    pub edge_id: String,
    pub home_partition: String,
    pub edge_key: String,
    pub from_node: String,
    pub to_node: String,
    pub cross_partition: bool,
    pub payload_sha256: String,
    pub sequence: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "record", rename_all = "snake_case", deny_unknown_fields)]
pub enum SimJournalEntry {
    Header {
        schema: String,
        network_id: String,
        tenant_id: String,
        namespace_id: String,
        placement_version: u8,
        contract_ref: GraphContractRefV1,
    },
    Fence {
        partition_id: String,
        owner_epoch: u64,
    },
    Event {
        event: Box<PartitionEvent>,
    },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SimQueryNode {
    pub node_id: String,
    pub partition_id: String,
    pub partition_key: String,
    pub payload_sha256: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SimQueryEdge {
    pub edge_id: String,
    pub home_partition: String,
    pub edge_key: String,
    pub from_node: String,
    pub to_node: String,
    pub cross_partition: bool,
    pub payload_sha256: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SimQueryPartition {
    pub partition_id: String,
    pub owner_epoch: u64,
    pub high_water_sequence: u64,
    pub checkpoint_sha256: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SimQueryResult {
    pub schema: String,
    pub snapshot_id: String,
    pub completeness: String,
    pub nodes: Vec<SimQueryNode>,
    pub edges: Vec<SimQueryEdge>,
    pub partitions: Vec<SimQueryPartition>,
    pub missing_partitions: Vec<String>,
    pub unknown_nodes: Vec<String>,
    pub truncation: Vec<String>,
    pub estimated_response_bytes: u32,
}

#[derive(Clone, Debug, Default)]
struct PartitionStore {
    partition_id: String,
    owner_epoch: u64,
    events: Vec<PartitionEvent>,
    nodes: BTreeMap<String, SimNodeRecord>,
    edges: BTreeMap<String, SimEdgeRecord>,
    incident: BTreeMap<String, BTreeSet<String>>,
}

impl PartitionStore {
    fn new(partition_id: &str) -> Self {
        Self {
            partition_id: partition_id.to_string(),
            owner_epoch: 1,
            events: Vec::new(),
            nodes: BTreeMap::new(),
            edges: BTreeMap::new(),
            incident: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Debug, Default)]
struct PartitionView {
    nodes: BTreeMap<String, SimNodeRecord>,
    edges: BTreeMap<String, SimEdgeRecord>,
}

/// Local deterministic simulator over two independent partition stores.
#[derive(Clone, Debug)]
pub struct GraphSimulator {
    network_id: String,
    tenant_id: String,
    namespace_id: String,
    placement_version: u8,
    contract_ref: GraphContractRefV1,
    stores: BTreeMap<String, PartitionStore>,
    event_locations: BTreeMap<String, String>,
    edge_locations: BTreeMap<String, String>,
    journal: Vec<SimJournalEntry>,
}

impl GraphSimulator {
    pub fn new(
        network_id: &str,
        tenant_id: &str,
        namespace_id: &str,
        contract_ref: GraphContractRefV1,
    ) -> Result<Self, String> {
        if !valid_scope_id(network_id)
            || !valid_scope_id(tenant_id)
            || !valid_scope_id(namespace_id)
        {
            return Err("simulator scope identifier is invalid".into());
        }
        contract_ref.validate()?;
        let mut stores = BTreeMap::new();
        for partition_id in SIM_PARTITIONS {
            stores.insert(partition_id.to_string(), PartitionStore::new(partition_id));
        }
        Ok(Self {
            network_id: network_id.to_string(),
            tenant_id: tenant_id.to_string(),
            namespace_id: namespace_id.to_string(),
            placement_version: PLACEMENT_VERSION,
            contract_ref,
            stores,
            event_locations: BTreeMap::new(),
            edge_locations: BTreeMap::new(),
            journal: Vec::new(),
        })
    }

    pub fn partition_ids(&self) -> Vec<String> {
        self.stores.keys().cloned().collect()
    }

    pub fn owner_epoch(&self, partition_id: &str) -> Result<u64, String> {
        self.stores
            .get(partition_id)
            .map(|store| store.owner_epoch)
            .ok_or_else(|| "unknown partition".to_string())
    }

    pub fn high_water_sequence(&self, partition_id: &str) -> Result<u64, String> {
        self.stores
            .get(partition_id)
            .map(|store| store.events.len() as u64)
            .ok_or_else(|| "unknown partition".to_string())
    }

    /// Explicit owner transfer. Only a strictly higher epoch can fence the
    /// current owner; ordinary appends cannot install an epoch by themselves.
    pub fn advance_owner_epoch(
        &mut self,
        partition_id: &str,
        new_epoch: u64,
    ) -> Result<(), String> {
        let store = self
            .stores
            .get_mut(partition_id)
            .ok_or_else(|| "unknown partition".to_string())?;
        if new_epoch <= store.owner_epoch {
            return Err("owner epoch must strictly increase".into());
        }
        store.owner_epoch = new_epoch;
        self.journal.push(SimJournalEntry::Fence {
            partition_id: partition_id.to_string(),
            owner_epoch: new_epoch,
        });
        Ok(())
    }

    /// Append a validated local event. Fencing, sequence contiguity, duplicate
    /// event IDs, causal dependencies and placement are all checked before
    /// any state is mutated.
    pub fn append(&mut self, event: PartitionEvent) -> Result<u64, String> {
        let PartitionEvent { envelope, mutation } = event;
        envelope.validate()?;
        if envelope.network_id != self.network_id
            || envelope.tenant_id != self.tenant_id
            || envelope.namespace_id != self.namespace_id
        {
            return Err("event scope does not match simulator scope".into());
        }
        let partition_id = envelope.partition_id.clone();
        let sequence = envelope.sequence;
        let event_id = envelope.event_id.clone();

        {
            let store = self
                .stores
                .get(&partition_id)
                .ok_or_else(|| "unknown partition".to_string())?;
            if envelope.partition_epoch < store.owner_epoch {
                return Err("stale partition epoch".into());
            }
            if envelope.partition_epoch > store.owner_epoch {
                return Err("partition epoch is not installed".into());
            }
            if self.event_locations.contains_key(&event_id) {
                return Err("duplicate event id".into());
            }
            let expected = store.events.len() as u64 + 1;
            if sequence < expected {
                return Err("sequence already committed".into());
            }
            if sequence > expected {
                return Err("sequence gap".into());
            }
        }

        for parent in &envelope.causal_parents {
            let parent_store = self
                .stores
                .get(&parent.partition_id)
                .ok_or_else(|| "causal parent partition is unknown".to_string())?;
            if parent.sequence > parent_store.events.len() as u64 {
                return Err("missing causal parent".into());
            }
            let committed = &parent_store.events[(parent.sequence - 1) as usize];
            if committed.envelope.partition_epoch != parent.partition_epoch {
                return Err("causal parent epoch does not match committed event".into());
            }
        }

        match &mutation {
            SimMutation::PutNode {
                node_id,
                partition_key,
                payload_sha256,
            } => {
                if envelope.event_type != EVENT_NODE_PUT
                    || !valid_event_type(&envelope.event_type)
                    || envelope.subject_id != *node_id
                    || !valid_hex_128(node_id)
                    || !valid_partition_key(partition_key)
                    || !valid_sha256(payload_sha256)
                {
                    return Err("invalid node put mutation".into());
                }
                if placement_partition(self.placement_version, partition_key)? != partition_id {
                    return Err("node partition key does not place in event partition".into());
                }
                if let Some((other_partition, _)) = self.find_node_current(node_id) {
                    if other_partition != partition_id {
                        return Err("node id already belongs to another partition".into());
                    }
                }
            }
            SimMutation::PutEdge {
                edge_id,
                edge_key,
                from_node,
                to_node,
                payload_sha256,
            } => {
                if envelope.event_type != EVENT_EDGE_PUT
                    || !valid_event_type(&envelope.event_type)
                    || envelope.subject_id != *edge_id
                    || !valid_hex_128(edge_id)
                    || !valid_partition_key(edge_key)
                    || !valid_hex_128(from_node)
                    || !valid_hex_128(to_node)
                    || from_node == to_node
                    || !valid_sha256(payload_sha256)
                {
                    return Err("invalid edge put mutation".into());
                }
                if placement_partition(self.placement_version, edge_key)? != partition_id {
                    return Err("edge partition key does not place in event partition".into());
                }
                if self.edge_locations.contains_key(edge_id) {
                    return Err("duplicate edge id".into());
                }
                for node_id in [from_node, to_node] {
                    if self.find_node_current(node_id).is_none() {
                        return Err("edge endpoint node does not exist".into());
                    }
                }
            }
        }

        match mutation {
            SimMutation::PutNode {
                node_id,
                partition_key,
                payload_sha256,
            } => {
                let record = SimNodeRecord {
                    node_id: node_id.clone(),
                    partition_id: partition_id.clone(),
                    partition_key: partition_key.clone(),
                    payload_sha256: payload_sha256.clone(),
                    sequence,
                };
                let store = self
                    .stores
                    .get_mut(&partition_id)
                    .ok_or_else(|| "unknown partition".to_string())?;
                store.nodes.insert(node_id.clone(), record);
                store.events.push(PartitionEvent {
                    envelope,
                    mutation: SimMutation::PutNode {
                        node_id,
                        partition_key,
                        payload_sha256,
                    },
                });
            }
            SimMutation::PutEdge {
                edge_id,
                edge_key,
                from_node,
                to_node,
                payload_sha256,
            } => {
                let (from_partition, _) = self
                    .find_node_current(&from_node)
                    .ok_or_else(|| "edge endpoint node does not exist".to_string())?;
                let (to_partition, _) = self
                    .find_node_current(&to_node)
                    .ok_or_else(|| "edge endpoint node does not exist".to_string())?;
                let cross_partition = from_partition != to_partition;
                let record = SimEdgeRecord {
                    edge_id: edge_id.clone(),
                    home_partition: partition_id.clone(),
                    edge_key: edge_key.clone(),
                    from_node: from_node.clone(),
                    to_node: to_node.clone(),
                    cross_partition,
                    payload_sha256: payload_sha256.clone(),
                    sequence,
                };
                let store = self
                    .stores
                    .get_mut(&partition_id)
                    .ok_or_else(|| "unknown partition".to_string())?;
                store.edges.insert(edge_id.clone(), record);
                store.events.push(PartitionEvent {
                    envelope,
                    mutation: SimMutation::PutEdge {
                        edge_id: edge_id.clone(),
                        edge_key,
                        from_node: from_node.clone(),
                        to_node: to_node.clone(),
                        payload_sha256,
                    },
                });
                if let Some(store) = self.stores.get_mut(&from_partition) {
                    store
                        .incident
                        .entry(from_node)
                        .or_default()
                        .insert(edge_id.clone());
                }
                if let Some(store) = self.stores.get_mut(&to_partition) {
                    store
                        .incident
                        .entry(to_node)
                        .or_default()
                        .insert(edge_id.clone());
                }
                self.edge_locations.insert(edge_id, partition_id.clone());
            }
        }
        self.event_locations.insert(event_id, partition_id.clone());
        let committed = self
            .stores
            .get(&partition_id)
            .and_then(|store| store.events.last())
            .cloned()
            .ok_or_else(|| "committed event missing".to_string())?;
        self.journal.push(SimJournalEntry::Event {
            event: Box::new(committed),
        });
        Ok(sequence)
    }

    fn find_node_current(&self, node_id: &str) -> Option<(String, SimNodeRecord)> {
        for (partition_id, store) in &self.stores {
            if let Some(node) = store.nodes.get(node_id) {
                return Some((partition_id.clone(), node.clone()));
            }
        }
        None
    }

    fn find_edge_current(&self, edge_id: &str) -> Option<(String, SimEdgeRecord)> {
        for (partition_id, store) in &self.stores {
            if let Some(edge) = store.edges.get(edge_id) {
                return Some((partition_id.clone(), edge.clone()));
            }
        }
        None
    }

    /// Domain-separated SHA-256 commitment over a partition prefix and its
    /// owner epoch. Checkpoint roots are simulation commitments, not proof of
    /// source truth or authorization.
    pub fn checkpoint_sha256(
        &self,
        partition_id: &str,
        owner_epoch: u64,
        sequence: u64,
    ) -> Result<String, String> {
        let store = self
            .stores
            .get(partition_id)
            .ok_or_else(|| "unknown partition".to_string())?;
        if sequence > store.events.len() as u64 {
            return Err("checkpoint sequence exceeds local high water".into());
        }
        let mut hasher = Sha256::new();
        hasher.update(b"turing.graph-sim-checkpoint.v1\n");
        hash_field(&mut hasher, partition_id.as_bytes());
        hasher.update(owner_epoch.to_be_bytes());
        hasher.update(sequence.to_be_bytes());
        for event in &store.events[..sequence as usize] {
            let bytes = serde_json::to_vec(event).map_err(|error| error.to_string())?;
            hash_field(&mut hasher, &bytes);
        }
        Ok(hex_digest(&hasher.finalize()))
    }

    /// Build a snapshot vector over the selected partitions. `completeness`
    /// must be declared explicitly by the caller.
    pub fn snapshot_vector(
        &self,
        partition_ids: &[&str],
        completeness: &str,
        created_at_unix_ms: u64,
    ) -> Result<GraphSnapshotVectorV1, String> {
        if !matches!(completeness, "complete" | "partial") {
            return Err("snapshot completeness must be complete or partial".into());
        }
        let ids: BTreeSet<&str> = partition_ids.iter().copied().collect();
        if ids.is_empty() {
            return Err("snapshot requires at least one partition".into());
        }
        let mut partitions = Vec::new();
        for partition_id in &ids {
            let store = self
                .stores
                .get(*partition_id)
                .ok_or_else(|| "unknown partition".to_string())?;
            let high_water_sequence = store.events.len() as u64;
            let checkpoint_sha256 =
                self.checkpoint_sha256(partition_id, store.owner_epoch, high_water_sequence)?;
            partitions.push(GraphPartitionWatermarkV1 {
                partition_id: (*partition_id).to_string(),
                owner_epoch: store.owner_epoch,
                high_water_sequence,
                checkpoint_sha256,
            });
        }
        let mut hasher = Sha256::new();
        hasher.update(b"turing.graph-sim-snapshot.v1\n");
        hash_field(&mut hasher, self.network_id.as_bytes());
        hash_field(&mut hasher, self.tenant_id.as_bytes());
        hash_field(&mut hasher, self.namespace_id.as_bytes());
        hash_field(&mut hasher, completeness.as_bytes());
        for watermark in &partitions {
            hash_field(&mut hasher, watermark.partition_id.as_bytes());
            hasher.update(watermark.owner_epoch.to_be_bytes());
            hasher.update(watermark.high_water_sequence.to_be_bytes());
            hash_field(&mut hasher, watermark.checkpoint_sha256.as_bytes());
        }
        let snapshot_id = hex_digest(&hasher.finalize())[..32].to_string();
        let snapshot = GraphSnapshotVectorV1 {
            schema: "turing.graph-snapshot-vector.v1".into(),
            network_id: self.network_id.clone(),
            tenant_id: self.tenant_id.clone(),
            namespace_id: self.namespace_id.clone(),
            snapshot_id,
            contract_ref: self.contract_ref.clone(),
            partitions,
            completeness: completeness.to_string(),
            created_at_unix_ms,
        };
        snapshot.validate()?;
        Ok(snapshot)
    }

    /// Bounded federated neighborhood read at a declared snapshot vector.
    /// Missing partitions, unknown nodes, truncation and stale/divergent
    /// snapshot metadata are always explicit; partial results never masquerade
    /// as complete.
    pub fn read_snapshot(
        &self,
        snapshot: &GraphSnapshotVectorV1,
        roots: &[String],
        budgets: &GraphQueryBudgetsV1,
    ) -> Result<SimQueryResult, String> {
        snapshot.validate()?;
        validate_query_budgets(budgets)?;
        if snapshot.network_id != self.network_id
            || snapshot.tenant_id != self.tenant_id
            || snapshot.namespace_id != self.namespace_id
        {
            return Err("snapshot scope does not match simulator scope".into());
        }
        let snapshot_ids: BTreeSet<&str> = snapshot
            .partitions
            .iter()
            .map(|watermark| watermark.partition_id.as_str())
            .collect();

        for partition_id in snapshot_ids.iter() {
            if !self.stores.contains_key(*partition_id) {
                return Err("snapshot references an unknown partition".into());
            }
        }
        if snapshot.completeness == "complete"
            && self
                .stores
                .keys()
                .any(|partition_id| !snapshot_ids.contains(partition_id.as_str()))
        {
            return Err("complete snapshot omits a local partition".into());
        }

        let mut missing_partitions: BTreeSet<String> = BTreeSet::new();
        let mut nodes_by_id: BTreeMap<String, SimNodeRecord> = BTreeMap::new();
        let mut edges_by_id: BTreeMap<String, SimEdgeRecord> = BTreeMap::new();
        let mut node_locations: BTreeMap<String, String> = BTreeMap::new();

        for watermark in &snapshot.partitions {
            let store = self
                .stores
                .get(&watermark.partition_id)
                .ok_or_else(|| "snapshot references an unknown partition".to_string())?;
            if watermark.owner_epoch < store.owner_epoch {
                return Err(format!(
                    "stale snapshot epoch for partition {}",
                    watermark.partition_id
                ));
            }
            if watermark.owner_epoch > store.owner_epoch {
                return Err(format!(
                    "snapshot epoch is not installed for partition {}",
                    watermark.partition_id
                ));
            }
            if watermark.high_water_sequence > store.events.len() as u64 {
                return Err(format!(
                    "snapshot watermark exceeds local high water for partition {}",
                    watermark.partition_id
                ));
            }
            let checkpoint = self.checkpoint_sha256(
                &watermark.partition_id,
                watermark.owner_epoch,
                watermark.high_water_sequence,
            )?;
            if checkpoint != watermark.checkpoint_sha256 {
                return Err(format!(
                    "snapshot checkpoint divergence for partition {}",
                    watermark.partition_id
                ));
            }
            let view = partition_view_at(store, watermark.high_water_sequence);
            for (node_id, node) in view.nodes {
                node_locations.insert(node_id.clone(), watermark.partition_id.clone());
                nodes_by_id.insert(node_id, node);
            }
            for (edge_id, edge) in view.edges {
                edges_by_id.insert(edge_id, edge);
            }
        }
        for partition_id in self.stores.keys() {
            if !snapshot_ids.contains(partition_id.as_str()) {
                missing_partitions.insert(partition_id.clone());
            }
        }

        let mut incident: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (edge_id, edge) in &edges_by_id {
            incident
                .entry(edge.from_node.clone())
                .or_default()
                .insert(edge_id.clone());
            incident
                .entry(edge.to_node.clone())
                .or_default()
                .insert(edge_id.clone());
        }

        let mut visited_nodes: BTreeMap<String, SimQueryNode> = BTreeMap::new();
        let mut visited_edges: BTreeMap<String, SimQueryEdge> = BTreeMap::new();
        let mut unknown_nodes: BTreeSet<String> = BTreeSet::new();
        let mut truncated: BTreeSet<String> = BTreeSet::new();
        let mut queue: VecDeque<(String, u8)> = VecDeque::new();
        let mut work_ms: u32 = 0;
        let mut estimated_response_bytes: u32 = 0;

        let sorted_roots: BTreeSet<&String> = roots.iter().collect();
        for root in sorted_roots {
            if nodes_by_id.contains_key(root) {
                queue.push_back((root.clone(), 0));
            } else if let Some((partition_id, _)) = self.find_node_current(root) {
                if !snapshot_ids.contains(partition_id.as_str()) {
                    missing_partitions.insert(partition_id);
                } else {
                    unknown_nodes.insert(root.clone());
                }
            } else {
                unknown_nodes.insert(root.clone());
            }
        }

        while let Some((node_id, depth)) = queue.pop_front() {
            if visited_nodes.contains_key(&node_id) {
                continue;
            }
            if work_ms >= budgets.deadline_ms {
                truncated.insert("deadline_ms".into());
                break;
            }
            work_ms += 1;
            if visited_nodes.len() >= budgets.max_nodes as usize {
                truncated.insert("max_nodes".into());
                break;
            }
            let Some(node) = nodes_by_id.get(&node_id) else {
                continue;
            };
            let node_view = SimQueryNode {
                node_id: node.node_id.clone(),
                partition_id: node.partition_id.clone(),
                partition_key: node.partition_key.clone(),
                payload_sha256: node.payload_sha256.clone(),
            };
            let node_bytes = serde_json::to_string(&node_view)
                .map_err(|error| error.to_string())?
                .len() as u32;
            if estimated_response_bytes.saturating_add(node_bytes) > budgets.max_response_bytes {
                truncated.insert("max_response_bytes".into());
                break;
            }
            estimated_response_bytes += node_bytes;
            visited_nodes.insert(node_id.clone(), node_view);

            let Some(edge_ids) = incident.get(&node_id) else {
                continue;
            };
            if depth >= budgets.max_hops {
                if edge_ids
                    .iter()
                    .any(|edge_id| !visited_edges.contains_key(edge_id))
                {
                    truncated.insert("max_hops".into());
                }
                continue;
            }
            for edge_id in edge_ids {
                if visited_edges.contains_key(edge_id) {
                    continue;
                }
                if visited_edges.len() >= budgets.max_edges as usize {
                    truncated.insert("max_edges".into());
                    break;
                }
                let Some(edge) = edges_by_id.get(edge_id) else {
                    if let Some((home, _)) = self.find_edge_current(edge_id) {
                        if !snapshot_ids.contains(home.as_str()) {
                            missing_partitions.insert(home);
                        }
                    }
                    continue;
                };
                let neighbor = if edge.from_node == node_id {
                    edge.to_node.clone()
                } else if edge.to_node == node_id {
                    edge.from_node.clone()
                } else {
                    continue;
                };
                let edge_view = SimQueryEdge {
                    edge_id: edge.edge_id.clone(),
                    home_partition: edge.home_partition.clone(),
                    edge_key: edge.edge_key.clone(),
                    from_node: edge.from_node.clone(),
                    to_node: edge.to_node.clone(),
                    cross_partition: edge.cross_partition,
                    payload_sha256: edge.payload_sha256.clone(),
                };
                let edge_bytes = serde_json::to_string(&edge_view)
                    .map_err(|error| error.to_string())?
                    .len() as u32;
                if estimated_response_bytes.saturating_add(edge_bytes) > budgets.max_response_bytes
                {
                    truncated.insert("max_response_bytes".into());
                    break;
                }
                estimated_response_bytes += edge_bytes;
                visited_edges.insert(edge_id.clone(), edge_view);

                if visited_nodes.contains_key(&neighbor) {
                    continue;
                }
                if nodes_by_id.contains_key(&neighbor) {
                    let already_queued = queue.iter().any(|(queued, _)| queued == &neighbor);
                    if !already_queued {
                        queue.push_back((neighbor, depth + 1));
                    }
                } else if let Some((partition_id, _)) = self.find_node_current(&neighbor) {
                    if !snapshot_ids.contains(partition_id.as_str()) {
                        missing_partitions.insert(partition_id);
                    } else {
                        unknown_nodes.insert(neighbor);
                    }
                } else {
                    unknown_nodes.insert(neighbor);
                }
            }
        }

        let completeness = if snapshot.completeness == "complete"
            && missing_partitions.is_empty()
            && unknown_nodes.is_empty()
            && truncated.is_empty()
        {
            "complete"
        } else {
            "partial"
        };
        let partitions = snapshot
            .partitions
            .iter()
            .map(|watermark| SimQueryPartition {
                partition_id: watermark.partition_id.clone(),
                owner_epoch: watermark.owner_epoch,
                high_water_sequence: watermark.high_water_sequence,
                checkpoint_sha256: watermark.checkpoint_sha256.clone(),
            })
            .collect();
        Ok(SimQueryResult {
            schema: QUERY_SCHEMA.into(),
            snapshot_id: snapshot.snapshot_id.clone(),
            completeness: completeness.into(),
            nodes: visited_nodes.into_values().collect(),
            edges: visited_edges.into_values().collect(),
            partitions,
            missing_partitions: missing_partitions.into_iter().collect(),
            unknown_nodes: unknown_nodes.into_iter().collect(),
            truncation: truncated.into_iter().collect(),
            estimated_response_bytes,
        })
    }

    /// Serialize the deterministic local journal (header + fences + events).
    pub fn to_journal(&self) -> Result<String, String> {
        let header = SimJournalEntry::Header {
            schema: JOURNAL_SCHEMA.into(),
            network_id: self.network_id.clone(),
            tenant_id: self.tenant_id.clone(),
            namespace_id: self.namespace_id.clone(),
            placement_version: self.placement_version,
            contract_ref: self.contract_ref.clone(),
        };
        let mut out = String::new();
        for entry in std::iter::once(&header).chain(self.journal.iter()) {
            let line = serde_json::to_string(entry).map_err(|error| error.to_string())?;
            if line.len() > MAX_JOURNAL_LINE_BYTES {
                return Err("journal entry exceeds byte limit".into());
            }
            out.push_str(&line);
            out.push('\n');
        }
        Ok(out)
    }

    /// Recover a simulator state by replaying a journal through the same
    /// validation and fencing checks used for live appends.
    pub fn recover(journal: &str) -> Result<Self, String> {
        let mut lines = journal.lines().filter(|line| !line.trim().is_empty());
        let header_line = lines.next().ok_or_else(|| "journal is empty".to_string())?;
        if header_line.len() > MAX_JOURNAL_LINE_BYTES {
            return Err("journal header exceeds byte limit".into());
        }
        let header = parse_journal_entry(header_line)?;
        let (network_id, tenant_id, namespace_id, placement_version, contract_ref) = match header {
            SimJournalEntry::Header {
                schema,
                network_id,
                tenant_id,
                namespace_id,
                placement_version,
                contract_ref,
            } => {
                if schema != JOURNAL_SCHEMA {
                    return Err("unsupported journal schema".into());
                }
                if placement_version != PLACEMENT_VERSION {
                    return Err("unsupported placement version".into());
                }
                (
                    network_id,
                    tenant_id,
                    namespace_id,
                    placement_version,
                    contract_ref,
                )
            }
            _ => return Err("journal must begin with a header".into()),
        };
        let _ = placement_version;
        let mut simulator =
            GraphSimulator::new(&network_id, &tenant_id, &namespace_id, contract_ref)?;
        for line in lines {
            if line.len() > MAX_JOURNAL_LINE_BYTES {
                return Err("journal entry exceeds byte limit".into());
            }
            match parse_journal_entry(line)? {
                SimJournalEntry::Header { .. } => {
                    return Err("journal contains multiple headers".into());
                }
                SimJournalEntry::Fence {
                    partition_id,
                    owner_epoch,
                } => simulator.advance_owner_epoch(&partition_id, owner_epoch)?,
                SimJournalEntry::Event { event } => {
                    simulator.append(*event)?;
                }
            }
        }
        Ok(simulator)
    }
}

fn partition_view_at(store: &PartitionStore, sequence: u64) -> PartitionView {
    let mut view = PartitionView::default();
    for event in store.events.iter().take(sequence as usize) {
        let event_sequence = event.envelope.sequence;
        match &event.mutation {
            SimMutation::PutNode {
                node_id,
                partition_key,
                payload_sha256,
            } => {
                view.nodes.insert(
                    node_id.clone(),
                    SimNodeRecord {
                        node_id: node_id.clone(),
                        partition_id: store.partition_id.clone(),
                        partition_key: partition_key.clone(),
                        payload_sha256: payload_sha256.clone(),
                        sequence: event_sequence,
                    },
                );
            }
            SimMutation::PutEdge {
                edge_id,
                edge_key,
                from_node,
                to_node,
                payload_sha256,
            } => {
                let cross_partition = store
                    .edges
                    .get(edge_id)
                    .map(|edge| edge.cross_partition)
                    .unwrap_or(false);
                view.edges.insert(
                    edge_id.clone(),
                    SimEdgeRecord {
                        edge_id: edge_id.clone(),
                        home_partition: store.partition_id.clone(),
                        edge_key: edge_key.clone(),
                        from_node: from_node.clone(),
                        to_node: to_node.clone(),
                        cross_partition,
                        payload_sha256: payload_sha256.clone(),
                        sequence: event_sequence,
                    },
                );
            }
        }
    }
    view
}

fn validate_query_budgets(budgets: &GraphQueryBudgetsV1) -> Result<(), String> {
    if budgets.max_hops > 8
        || budgets.max_nodes == 0
        || budgets.max_nodes > 100_000
        || budgets.max_edges == 0
        || budgets.max_edges > 500_000
        || budgets.max_response_bytes < 1024
        || budgets.max_response_bytes > 16_777_216
        || budgets.deadline_ms == 0
        || budgets.deadline_ms > 30_000
    {
        return Err("query budgets are outside their bounds".into());
    }
    Ok(())
}

fn parse_journal_entry(line: &str) -> Result<SimJournalEntry, String> {
    let value = parse_strict_json(line)?;
    serde_json::from_value(value).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::{GraphCausalParentV1, GraphSignerV1};

    const SIGNATURE: &str =
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const OTHER_SIGNATURE: &str =
        "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
    const CONTRACT_DIGEST: &str =
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const CREATED_AT: u64 = 1_797_960_000_000;

    fn contract_ref() -> GraphContractRefV1 {
        GraphContractRefV1 {
            registry_id: "local-test-registry".into(),
            contract_id: "world-observation-v1".into(),
            version: 1,
            digest_sha256: CONTRACT_DIGEST.into(),
        }
    }

    fn simulator() -> GraphSimulator {
        GraphSimulator::new(
            "turing-devnet",
            "demo-tenant",
            "world-context",
            contract_ref(),
        )
        .expect("valid simulator")
    }

    fn hex_id(value: u64) -> String {
        format!("{value:032x}")
    }

    fn hex_digest_value(value: u64) -> String {
        format!("{value:064x}")
    }

    fn key_for(target_partition: &str, prefix: &str) -> String {
        for index in 0..1000 {
            let key = format!("{prefix}-{index}");
            if placement_partition(PLACEMENT_VERSION, &key).expect("placement") == target_partition
            {
                return key;
            }
        }
        panic!("no placement key found");
    }

    #[allow(clippy::too_many_arguments)]
    fn envelope(
        partition_id: &str,
        epoch: u64,
        sequence: u64,
        event_id: &str,
        event_type: &str,
        subject_id: &str,
        causal_parents: Vec<GraphCausalParentV1>,
    ) -> GraphEventEnvelopeV1 {
        GraphEventEnvelopeV1 {
            schema: "turing.graph-event-envelope.v1".into(),
            network_id: "turing-devnet".into(),
            tenant_id: "demo-tenant".into(),
            namespace_id: "world-context".into(),
            partition_id: partition_id.into(),
            partition_epoch: epoch,
            sequence,
            event_id: event_id.into(),
            event_type: event_type.into(),
            subject_id: subject_id.into(),
            causal_parents,
            payload_sha256: hex_digest_value(sequence),
            contract_ref: contract_ref(),
            signer: GraphSignerV1 {
                key_id: "demo:ingest:01".into(),
                suite_id: "ed25519-v1".into(),
                signature_base64url: SIGNATURE.into(),
            },
            created_at_unix_ms: CREATED_AT,
            clock_uncertainty_ms: 25,
        }
    }

    fn node_event(
        partition_id: &str,
        epoch: u64,
        sequence: u64,
        event_id: &str,
        node_id: &str,
        partition_key: &str,
        parents: Vec<GraphCausalParentV1>,
    ) -> PartitionEvent {
        PartitionEvent {
            envelope: envelope(
                partition_id,
                epoch,
                sequence,
                event_id,
                EVENT_NODE_PUT,
                node_id,
                parents,
            ),
            mutation: SimMutation::PutNode {
                node_id: node_id.into(),
                partition_key: partition_key.into(),
                payload_sha256: hex_digest_value(100 + sequence),
            },
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn edge_event(
        partition_id: &str,
        epoch: u64,
        sequence: u64,
        event_id: &str,
        edge_id: &str,
        edge_key: &str,
        from_node: &str,
        to_node: &str,
        parents: Vec<GraphCausalParentV1>,
    ) -> PartitionEvent {
        PartitionEvent {
            envelope: envelope(
                partition_id,
                epoch,
                sequence,
                event_id,
                EVENT_EDGE_PUT,
                edge_id,
                parents,
            ),
            mutation: SimMutation::PutEdge {
                edge_id: edge_id.into(),
                edge_key: edge_key.into(),
                from_node: from_node.into(),
                to_node: to_node.into(),
                payload_sha256: hex_digest_value(200 + sequence),
            },
        }
    }

    fn budgets() -> GraphQueryBudgetsV1 {
        GraphQueryBudgetsV1 {
            max_hops: 4,
            max_nodes: 100,
            max_edges: 100,
            max_response_bytes: 65_536,
            deadline_ms: 1_000,
        }
    }

    fn populate_cross_partition_edge(sim: &mut GraphSimulator) -> (String, String, String) {
        let p0 = SIM_PARTITIONS[0];
        let p1 = SIM_PARTITIONS[1];
        let key_a = key_for(p0, "node-a");
        let key_b = key_for(p1, "node-b");
        let node_a = hex_id(1);
        let node_b = hex_id(2);
        let edge_id = hex_id(3);
        sim.append(node_event(p0, 1, 1, &hex_id(11), &node_a, &key_a, vec![]))
            .expect("node a");
        sim.append(node_event(p1, 1, 1, &hex_id(12), &node_b, &key_b, vec![]))
            .expect("node b");
        let edge_key = key_for(p0, "edge-a-b");
        sim.append(edge_event(
            p0,
            1,
            2,
            &hex_id(13),
            &edge_id,
            &edge_key,
            &node_a,
            &node_b,
            vec![GraphCausalParentV1 {
                partition_id: p1.into(),
                partition_epoch: 1,
                sequence: 1,
            }],
        ))
        .expect("cross edge");
        (node_a, node_b, edge_id)
    }

    #[test]
    fn golden_query_result() {
        let mut sim = simulator();
        let (node_a, _node_b, _edge_id) = populate_cross_partition_edge(&mut sim);
        let snapshot = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        let result = sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &budgets())
            .unwrap();
        assert_eq!(result.completeness, "complete");
        assert_eq!(result.nodes.len(), 2);
        assert_eq!(result.edges.len(), 1);
        assert!(result.edges[0].cross_partition);
        assert_eq!(result.estimated_response_bytes, 675);
    }

    #[test]
    fn golden_checkpoint_and_snapshot_vectors() {
        let mut sim = simulator();
        let _ = populate_cross_partition_edge(&mut sim);
        let cp0 = sim.checkpoint_sha256(SIM_PARTITIONS[0], 1, 2).unwrap();
        let cp1 = sim.checkpoint_sha256(SIM_PARTITIONS[1], 1, 1).unwrap();
        let snap = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        assert_eq!(
            cp0,
            "3082dcccc1c5c5d1e658a4a9db2d076d9f85c9ef788c60bddcf873d78ae83ff9"
        );
        assert_eq!(
            cp1,
            "331dbdbdd4340cef96e9724eff6cad34ec065061992a853f6a87bc1b78ff72a8"
        );
        assert_eq!(snap.snapshot_id, "c1bf0e4ac9231b5dd9f1d392b929dbaa");
    }

    #[test]
    fn placement_is_deterministic_and_versioned() {
        let p0 = SIM_PARTITIONS[0];
        let p1 = SIM_PARTITIONS[1];
        assert_eq!(
            placement_partition(PLACEMENT_VERSION, "node-a-0").ok(),
            placement_partition(PLACEMENT_VERSION, "node-a-0").ok()
        );
        assert_eq!(
            placement_partition(PLACEMENT_VERSION, &key_for(p0, "k")),
            Ok(p0)
        );
        assert_eq!(
            placement_partition(PLACEMENT_VERSION, &key_for(p1, "k")),
            Ok(p1)
        );
        assert!(placement_partition(PLACEMENT_VERSION + 1, "key").is_err());
        assert!(placement_partition(PLACEMENT_VERSION, "").is_err());
    }

    #[test]
    fn stores_events_in_independent_partitions_and_reads_cross_partition_edges() {
        let mut sim = simulator();
        let (node_a, node_b, edge_id) = populate_cross_partition_edge(&mut sim);
        assert_eq!(sim.high_water_sequence(SIM_PARTITIONS[0]).unwrap(), 2);
        assert_eq!(sim.high_water_sequence(SIM_PARTITIONS[1]).unwrap(), 1);

        let snapshot = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .expect("snapshot");
        let result = sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &budgets())
            .expect("query");
        assert_eq!(result.schema, QUERY_SCHEMA);
        assert_eq!(result.completeness, "complete");
        assert_eq!(result.nodes.len(), 2);
        assert_eq!(result.edges.len(), 1);
        assert_eq!(result.edges[0].edge_id, edge_id);
        assert!(result.edges[0].cross_partition);
        assert_eq!(result.edges[0].from_node, node_a);
        assert_eq!(result.edges[0].to_node, node_b);
        assert!(result.missing_partitions.is_empty());
        assert!(result.truncation.is_empty());
    }

    #[test]
    fn rejects_sequence_gaps_duplicates_and_stale_or_uninstalled_epochs() {
        let mut sim = simulator();
        let p0 = SIM_PARTITIONS[0];
        let key = key_for(p0, "node");
        let node = hex_id(1);
        assert!(sim
            .append(node_event(p0, 1, 2, &hex_id(11), &node, &key, vec![]))
            .unwrap_err()
            .contains("sequence gap"));
        sim.append(node_event(p0, 1, 1, &hex_id(11), &node, &key, vec![]))
            .expect("first append");

        assert!(sim
            .append(node_event(p0, 1, 2, &hex_id(11), &node, &key, vec![]))
            .unwrap_err()
            .contains("duplicate event id"));
        assert!(sim
            .append(node_event(p0, 1, 1, &hex_id(12), &node, &key, vec![]))
            .unwrap_err()
            .contains("sequence already committed"));

        sim.advance_owner_epoch(p0, 2).expect("fence");
        assert!(sim.advance_owner_epoch(p0, 2).is_err());
        assert_eq!(sim.owner_epoch(p0).unwrap(), 2);
        assert!(sim
            .append(node_event(
                p0,
                1,
                2,
                &hex_id(13),
                &hex_id(2),
                &key_for(p0, "node-2"),
                vec![]
            ))
            .unwrap_err()
            .contains("stale partition epoch"));
        assert!(sim
            .append(node_event(
                p0,
                3,
                2,
                &hex_id(14),
                &hex_id(2),
                &key_for(p0, "node-2"),
                vec![]
            ))
            .unwrap_err()
            .contains("partition epoch is not installed"));
        sim.append(node_event(
            p0,
            2,
            2,
            &hex_id(15),
            &hex_id(2),
            &key_for(p0, "node-2"),
            vec![],
        ))
        .expect("event under new epoch");
    }

    #[test]
    fn rejects_tampered_events_bad_placement_and_missing_causal_parents() {
        let mut sim = simulator();
        let (node_a, _node_b, _edge_id) = populate_cross_partition_edge(&mut sim);
        let p0 = SIM_PARTITIONS[0];
        let p1 = SIM_PARTITIONS[1];

        let mut tampered = node_event(
            p0,
            1,
            3,
            &hex_id(20),
            &hex_id(21),
            &key_for(p0, "n"),
            vec![],
        );
        tampered.envelope.subject_id = hex_id(22);
        assert!(sim
            .append(tampered)
            .unwrap_err()
            .contains("invalid node put mutation"));

        let wrong_partition = node_event(
            p1,
            1,
            2,
            &hex_id(23),
            &hex_id(24),
            &key_for(p0, "n"),
            vec![],
        );
        assert!(sim
            .append(wrong_partition)
            .unwrap_err()
            .contains("does not place in event partition"));

        let missing_parent = node_event(
            p1,
            1,
            2,
            &hex_id(25),
            &hex_id(26),
            &key_for(p1, "n"),
            vec![GraphCausalParentV1 {
                partition_id: SIM_PARTITIONS[0].into(),
                partition_epoch: 1,
                sequence: 9,
            }],
        );
        assert!(sim
            .append(missing_parent)
            .unwrap_err()
            .contains("missing causal parent"));

        let wrong_epoch_parent = node_event(
            p1,
            1,
            2,
            &hex_id(27),
            &hex_id(28),
            &key_for(p1, "n"),
            vec![GraphCausalParentV1 {
                partition_id: p1.into(),
                partition_epoch: 2,
                sequence: 1,
            }],
        );
        assert!(sim
            .append(wrong_epoch_parent)
            .unwrap_err()
            .contains("causal parent epoch does not match"));

        let mut bad_signature = node_event(
            p1,
            1,
            2,
            &hex_id(29),
            &hex_id(30),
            &key_for(p1, "n"),
            vec![],
        );
        bad_signature.envelope.signer.signature_base64url = OTHER_SIGNATURE[..79].to_string();
        assert!(sim.append(bad_signature).is_err());

        let mut bad_payload = node_event(
            p1,
            1,
            2,
            &hex_id(31),
            &hex_id(32),
            &key_for(p1, "n"),
            vec![],
        );
        if let SimMutation::PutNode { payload_sha256, .. } = &mut bad_payload.mutation {
            *payload_sha256 = "xyz".into();
        }
        assert!(sim
            .append(bad_payload)
            .unwrap_err()
            .contains("invalid node put mutation"));

        // The valid body was never mutated by rejected appends.
        assert_eq!(sim.high_water_sequence(p0).unwrap(), 2);
        assert_eq!(sim.high_water_sequence(p1).unwrap(), 1);
        // The original cross-partition event remains readable.
        let snapshot = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        assert_eq!(
            sim.read_snapshot(&snapshot, std::slice::from_ref(&node_a), &budgets())
                .unwrap()
                .nodes
                .len(),
            2
        );
    }

    #[test]
    fn snapshots_reject_stale_epochs_tampered_checkpoints_and_completeness_claims() {
        let mut sim = simulator();
        let (node_a, _node_b, _edge_id) = populate_cross_partition_edge(&mut sim);
        let snapshot = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();

        let mut bad_checkpoint = snapshot.clone();
        bad_checkpoint.partitions[0].checkpoint_sha256 = "c".repeat(64);
        assert!(sim
            .read_snapshot(&bad_checkpoint, std::slice::from_ref(&node_a), &budgets())
            .unwrap_err()
            .contains("checkpoint divergence"));

        let mut future_watermark = snapshot.clone();
        future_watermark.partitions[0].high_water_sequence += 1;
        assert!(sim
            .read_snapshot(&future_watermark, std::slice::from_ref(&node_a), &budgets())
            .is_err());

        let incomplete_complete = sim
            .snapshot_vector(&[SIM_PARTITIONS[0]], "complete", CREATED_AT)
            .unwrap();
        assert!(sim
            .read_snapshot(
                &incomplete_complete,
                std::slice::from_ref(&node_a),
                &budgets()
            )
            .unwrap_err()
            .contains("complete snapshot omits"));

        sim.advance_owner_epoch(SIM_PARTITIONS[0], 2).unwrap();
        assert!(sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &budgets())
            .unwrap_err()
            .contains("stale snapshot epoch"));
        let fresh = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        assert_eq!(
            sim.read_snapshot(&fresh, std::slice::from_ref(&node_a), &budgets())
                .unwrap()
                .completeness,
            "complete"
        );
    }

    #[test]
    fn partial_snapshots_and_budgets_return_explicit_incomplete_results() {
        let mut sim = simulator();
        let (node_a, _node_b, _edge_id) = populate_cross_partition_edge(&mut sim);

        let partial_snapshot = sim
            .snapshot_vector(&[SIM_PARTITIONS[0]], "partial", CREATED_AT)
            .unwrap();
        let partial = sim
            .read_snapshot(&partial_snapshot, std::slice::from_ref(&node_a), &budgets())
            .unwrap();
        assert_eq!(partial.completeness, "partial");
        assert_eq!(
            partial.missing_partitions,
            vec![SIM_PARTITIONS[1].to_string()]
        );
        assert_eq!(partial.nodes.len(), 1);
        assert_eq!(partial.edges.len(), 1);
        assert!(partial.edges[0].cross_partition);

        // Add a second local edge so max_edges can be exercised.
        let p0 = SIM_PARTITIONS[0];
        let node_c = hex_id(40);
        let edge2 = hex_id(41);
        sim.append(node_event(
            p0,
            1,
            3,
            &hex_id(42),
            &node_c,
            &key_for(p0, "node-c"),
            vec![],
        ))
        .unwrap();
        sim.append(edge_event(
            p0,
            1,
            4,
            &hex_id(43),
            &edge2,
            &key_for(p0, "edge-a-c"),
            &node_a,
            &node_c,
            vec![],
        ))
        .unwrap();
        let snapshot = sim
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        let mut hop_budget = budgets();
        hop_budget.max_hops = 0;
        let hop_limited = sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &hop_budget)
            .unwrap();
        assert_eq!(hop_limited.completeness, "partial");
        assert!(hop_limited.truncation.contains(&"max_hops".to_string()));
        assert_eq!(hop_limited.nodes.len(), 1);

        let mut node_budget = budgets();
        node_budget.max_nodes = 1;
        let node_limited = sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &node_budget)
            .unwrap();
        assert_eq!(node_limited.completeness, "partial");
        assert!(node_limited.truncation.contains(&"max_nodes".to_string()));

        let mut edge_budget = budgets();
        edge_budget.max_edges = 1;
        edge_budget.max_nodes = 2;
        let edge_limited = sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &edge_budget)
            .unwrap();
        assert_eq!(edge_limited.completeness, "partial");
        assert!(edge_limited.truncation.contains(&"max_edges".to_string()));

        let mut byte_budget = budgets();
        byte_budget.max_response_bytes = 1024;
        let mut many = simulator();
        let p0 = SIM_PARTITIONS[0];
        let root_key = key_for(p0, "root");
        let root = hex_id(900);
        many.append(node_event(
            p0,
            1,
            1,
            &hex_id(1000),
            &root,
            &root_key,
            vec![],
        ))
        .unwrap();
        let mut previous = root.clone();
        for index in 0..5u64 {
            let node = hex_id(900 + index + 1);
            let edge = hex_id(950 + index);
            let sequence = 2 + index * 2;
            many.append(node_event(
                p0,
                1,
                sequence,
                &hex_id(1000 + sequence),
                &node,
                &key_for(p0, &format!("node-{index}")),
                vec![],
            ))
            .unwrap();
            many.append(edge_event(
                p0,
                1,
                sequence + 1,
                &hex_id(1000 + sequence + 1),
                &edge,
                &key_for(p0, &format!("edge-{index}")),
                &previous,
                &node,
                vec![],
            ))
            .unwrap();
            previous = node;
        }
        let many_snapshot = many
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        let byte_result = many
            .read_snapshot(&many_snapshot, &[root], &byte_budget)
            .unwrap();
        assert_eq!(byte_result.completeness, "partial");
        assert!(byte_result
            .truncation
            .contains(&"max_response_bytes".to_string()));
        assert!(byte_result.estimated_response_bytes <= byte_budget.max_response_bytes);

        let unknown = many;
        let unknown_result = unknown
            .read_snapshot(&many_snapshot, &[hex_id(9999)], &budgets())
            .unwrap();
        assert_eq!(unknown_result.completeness, "partial");
        assert_eq!(unknown_result.unknown_nodes, vec![hex_id(9999)]);

        let mut deadline_budget = budgets();
        deadline_budget.deadline_ms = 1;
        let deadline_limited = sim
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &deadline_budget)
            .unwrap();
        assert_eq!(deadline_limited.completeness, "partial");
        assert!(
            deadline_limited
                .truncation
                .contains(&"deadline_ms".to_string())
                || deadline_limited.nodes.len() <= 1
        );
    }

    #[test]
    fn restart_recovery_replays_journal_to_the_same_state() {
        let mut sim = simulator();
        let (node_a, _node_b, edge_id) = populate_cross_partition_edge(&mut sim);
        let p1 = SIM_PARTITIONS[1];
        let key_c = key_for(p1, "node-c");
        let node_c = hex_id(4);
        sim.append(node_event(
            p1,
            1,
            2,
            &hex_id(14),
            &node_c,
            &key_c,
            vec![GraphCausalParentV1 {
                partition_id: SIM_PARTITIONS[0].into(),
                partition_epoch: 1,
                sequence: 2,
            }],
        ))
        .unwrap();
        sim.advance_owner_epoch(SIM_PARTITIONS[0], 2).unwrap();
        sim.append(node_event(
            SIM_PARTITIONS[0],
            2,
            3,
            &hex_id(15),
            &hex_id(5),
            &key_for(SIM_PARTITIONS[0], "node-d"),
            vec![GraphCausalParentV1 {
                partition_id: p1.into(),
                partition_epoch: 1,
                sequence: 2,
            }],
        ))
        .unwrap();

        let journal = sim.to_journal().expect("journal");
        let recovered = GraphSimulator::recover(&journal).expect("recovery");
        assert_eq!(recovered.to_journal().unwrap(), journal);
        assert_eq!(recovered.owner_epoch(SIM_PARTITIONS[0]).unwrap(), 2);
        assert_eq!(recovered.high_water_sequence(SIM_PARTITIONS[0]).unwrap(), 3);
        assert_eq!(recovered.high_water_sequence(p1).unwrap(), 2);

        let snapshot = recovered
            .snapshot_vector(&SIM_PARTITIONS, "complete", CREATED_AT)
            .unwrap();
        let result = recovered
            .read_snapshot(&snapshot, std::slice::from_ref(&node_a), &budgets())
            .unwrap();
        assert!(result.edges.iter().any(|edge| edge.edge_id == edge_id));

        let mut recovered_again = recovered;
        assert!(recovered_again
            .append(node_event(
                SIM_PARTITIONS[0],
                1,
                4,
                &hex_id(16),
                &hex_id(6),
                &key_for(SIM_PARTITIONS[0], "node-e"),
                vec![],
            ))
            .unwrap_err()
            .contains("stale partition epoch"));
        recovered_again
            .append(node_event(
                SIM_PARTITIONS[0],
                2,
                4,
                &hex_id(17),
                &hex_id(7),
                &key_for(SIM_PARTITIONS[0], "node-f"),
                vec![],
            ))
            .unwrap();
    }
}
