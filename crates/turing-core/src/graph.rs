//! Versioned contracts for Turing's storage-neutral distributed graph protocol.
//!
//! This module validates envelope shape and invariants only. It does not
//! authenticate signatures, establish freshness, verify ledger finality,
//! or prove that an observation is true.
use crate::{parse_strict_json, valid_sha256};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const MAX_GRAPH_ENVELOPE_BYTES: usize = 16 * 1024;
const MAX_CAUSAL_PARENTS: usize = 64;
const MAX_SNAPSHOT_PARTITIONS: usize = 4096;
const MAX_CAPABILITY_PARTITIONS: usize = 64;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphCausalParentV1 {
    pub partition_id: String,
    pub partition_epoch: u64,
    pub sequence: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphContractRefV1 {
    pub registry_id: String,
    pub contract_id: String,
    pub version: u64,
    pub digest_sha256: String,
}

impl GraphContractRefV1 {
    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.registry_id.trim().is_empty()
            || self.registry_id.len() > 128
            || self.contract_id.trim().is_empty()
            || self.contract_id.len() > 128
            || self.version == 0
            || !valid_sha256(&self.digest_sha256)
        {
            return Err("graph contract reference is invalid".into());
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphSignerV1 {
    pub key_id: String,
    pub suite_id: String,
    pub signature_base64url: String,
}

impl GraphSignerV1 {
    pub(crate) fn validate_shape(&self) -> Result<(), String> {
        if self.key_id.trim().is_empty()
            || self.key_id.len() > 256
            || self.suite_id.is_empty()
            || self.suite_id.len() > 64
            || !self.suite_id.bytes().all(|byte| {
                byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"._-".contains(&byte)
            })
            || !(80..=128).contains(&self.signature_base64url.len())
            || !self
                .signature_base64url
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        {
            return Err("graph signer fields are invalid".into());
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphEventEnvelopeV1 {
    pub schema: String,
    pub network_id: String,
    pub tenant_id: String,
    pub namespace_id: String,
    pub partition_id: String,
    pub partition_epoch: u64,
    pub sequence: u64,
    pub event_id: String,
    pub event_type: String,
    pub subject_id: String,
    pub causal_parents: Vec<GraphCausalParentV1>,
    pub payload_sha256: String,
    pub contract_ref: GraphContractRefV1,
    pub signer: GraphSignerV1,
    pub created_at_unix_ms: u64,
    pub clock_uncertainty_ms: u64,
}

impl GraphEventEnvelopeV1 {
    pub fn from_json(text: &str) -> Result<Self, String> {
        if text.is_empty() || text.len() > MAX_GRAPH_ENVELOPE_BYTES {
            return Err("graph event envelope is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let envelope: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        envelope.validate()?;
        Ok(envelope)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema != "turing.graph-event-envelope.v1"
            || !valid_scope_id(&self.network_id)
            || !valid_scope_id(&self.tenant_id)
            || !valid_scope_id(&self.namespace_id)
            || !valid_partition_id(&self.partition_id)
            || self.partition_epoch == 0
            || self.sequence == 0
            || !valid_hex_128(&self.event_id)
            || !valid_event_type(&self.event_type)
            || !valid_hex_128(&self.subject_id)
            || !valid_sha256(&self.payload_sha256)
            || self.causal_parents.len() > MAX_CAUSAL_PARENTS
            || self.clock_uncertainty_ms > 86_400_000
        {
            return Err("graph event envelope header is invalid".into());
        }
        self.contract_ref.validate()?;
        self.signer.validate_shape()?;

        let mut seen = HashSet::new();
        for parent in &self.causal_parents {
            if !valid_partition_id(&parent.partition_id)
                || parent.partition_epoch == 0
                || parent.sequence == 0
                || !seen.insert((
                    parent.partition_id.as_str(),
                    parent.partition_epoch,
                    parent.sequence,
                ))
            {
                return Err("graph event causal parent is invalid or duplicated".into());
            }
            if parent.partition_id == self.partition_id
                && parent.partition_epoch == self.partition_epoch
                && parent.sequence >= self.sequence
            {
                return Err("same-partition causal parent must precede the event".into());
            }
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphPartitionWatermarkV1 {
    pub partition_id: String,
    pub owner_epoch: u64,
    pub high_water_sequence: u64,
    pub checkpoint_sha256: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphSnapshotVectorV1 {
    pub schema: String,
    pub network_id: String,
    pub tenant_id: String,
    pub namespace_id: String,
    pub snapshot_id: String,
    pub contract_ref: GraphContractRefV1,
    pub partitions: Vec<GraphPartitionWatermarkV1>,
    pub completeness: String,
    pub created_at_unix_ms: u64,
}

impl GraphSnapshotVectorV1 {
    pub fn from_json(text: &str) -> Result<Self, String> {
        if text.is_empty() || text.len() > MAX_GRAPH_ENVELOPE_BYTES {
            return Err("graph snapshot vector is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let snapshot: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        snapshot.validate()?;
        Ok(snapshot)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema != "turing.graph-snapshot-vector.v1"
            || !valid_scope_id(&self.network_id)
            || !valid_scope_id(&self.tenant_id)
            || !valid_scope_id(&self.namespace_id)
            || !valid_hex_128(&self.snapshot_id)
            || self.partitions.is_empty()
            || self.partitions.len() > MAX_SNAPSHOT_PARTITIONS
            || !matches!(self.completeness.as_str(), "complete" | "partial")
        {
            return Err("graph snapshot vector header is invalid".into());
        }
        self.contract_ref.validate()?;

        let mut previous: Option<&str> = None;
        let mut seen = HashSet::new();
        for partition in &self.partitions {
            if !valid_partition_id(&partition.partition_id)
                || partition.owner_epoch == 0
                || !valid_sha256(&partition.checkpoint_sha256)
                || !seen.insert(partition.partition_id.as_str())
            {
                return Err("graph snapshot partition watermark is invalid or duplicated".into());
            }
            if previous.is_some_and(|value| value >= partition.partition_id.as_str()) {
                return Err("graph snapshot partitions must be sorted by partition_id".into());
            }
            previous = Some(&partition.partition_id);
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphQueryBudgetsV1 {
    pub max_hops: u8,
    pub max_nodes: u32,
    pub max_edges: u32,
    pub max_response_bytes: u32,
    pub deadline_ms: u32,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphCapabilityV1 {
    pub schema: String,
    pub capability_id: String,
    pub subject_key_id: String,
    pub audience: String,
    pub network_id: String,
    pub tenant_id: String,
    pub namespace_id: String,
    pub operations: Vec<String>,
    pub partition_scope: Vec<String>,
    pub budgets: GraphQueryBudgetsV1,
    pub not_before_unix_ms: u64,
    pub expires_at_unix_ms: u64,
    pub nonce: String,
    pub policy_ref: GraphContractRefV1,
    pub issuer: GraphSignerV1,
}

impl GraphCapabilityV1 {
    pub fn from_json(text: &str) -> Result<Self, String> {
        if text.is_empty() || text.len() > MAX_GRAPH_ENVELOPE_BYTES {
            return Err("graph capability is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let capability: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        capability.validate()?;
        Ok(capability)
    }

    pub fn validate(&self) -> Result<(), String> {
        const ALLOWED_OPERATIONS: &[&str] = &[
            "graph.read",
            "graph.query",
            "graph.append",
            "checkpoint.read",
            "checkpoint.propose",
        ];
        if self.schema != "turing.graph-capability.v1"
            || !valid_hex_128(&self.capability_id)
            || self.subject_key_id.trim().is_empty()
            || self.subject_key_id.len() > 256
            || self.audience.trim().is_empty()
            || self.audience.len() > 256
            || !valid_scope_id(&self.network_id)
            || !valid_scope_id(&self.tenant_id)
            || !valid_scope_id(&self.namespace_id)
            || self.operations.is_empty()
            || self.operations.len() > 16
            || self.partition_scope.is_empty()
            || self.partition_scope.len() > MAX_CAPABILITY_PARTITIONS
            || self.not_before_unix_ms >= self.expires_at_unix_ms
            || !valid_hex_128(&self.nonce)
        {
            return Err("graph capability header is invalid".into());
        }
        self.policy_ref.validate()?;
        self.issuer.validate_shape()?;

        let mut operations = HashSet::new();
        for operation in &self.operations {
            if !ALLOWED_OPERATIONS.contains(&operation.as_str()) || !operations.insert(operation) {
                return Err("graph capability operation is unsupported or duplicated".into());
            }
        }
        let mut partitions = HashSet::new();
        for partition in &self.partition_scope {
            if !valid_partition_id(partition) || !partitions.insert(partition) {
                return Err("graph capability partition scope is invalid or duplicated".into());
            }
        }
        let b = &self.budgets;
        if b.max_hops > 8
            || b.max_nodes == 0
            || b.max_nodes > 100_000
            || b.max_edges == 0
            || b.max_edges > 500_000
            || b.max_response_bytes < 1024
            || b.max_response_bytes > 16_777_216
            || b.deadline_ms == 0
            || b.deadline_ms > 30_000
        {
            return Err("graph capability query budgets are outside their bounds".into());
        }
        Ok(())
    }
}

pub(crate) fn valid_scope_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || *byte == b'-')
}

pub(crate) fn valid_partition_id(value: &str) -> bool {
    let mut bytes = value.bytes();
    bytes
        .next()
        .is_some_and(|byte| byte.is_ascii_alphanumeric())
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._:-".contains(&byte))
}

pub(crate) fn valid_event_type(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 128
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"._-".contains(byte))
}

pub(crate) fn valid_hex_128(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphSchemaRefV1 {
    pub schema_id: String,
    pub version: u64,
    pub digest_sha256: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphInterfaceRefV1 {
    pub interface_id: String,
    pub version: u64,
    pub digest_sha256: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphComponentDependencyV1 {
    pub component_id: String,
    pub payload_sha256: String,
}

/// A graph object manifest. The referenced payload remains in object storage.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct GraphComponentManifestV1 {
    pub schema: String,
    pub component_id: String,
    pub component_type: String,
    pub component_version: u64,
    pub network_id: String,
    pub tenant_id: String,
    pub namespace_id: String,
    pub payload_sha256: String,
    pub schema_refs: Vec<GraphSchemaRefV1>,
    pub interface_refs: Vec<GraphInterfaceRefV1>,
    pub dependencies: Vec<GraphComponentDependencyV1>,
    pub required_capabilities: Vec<String>,
    pub contract_ref: GraphContractRefV1,
    pub signer: GraphSignerV1,
    pub created_at_unix_ms: u64,
}

impl GraphComponentManifestV1 {
    pub fn from_json(text: &str) -> Result<Self, String> {
        if text.is_empty() || text.len() > MAX_GRAPH_ENVELOPE_BYTES {
            return Err("graph component manifest is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let manifest: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        manifest.validate()?;
        Ok(manifest)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema != "turing.graph-component-manifest.v1"
            || !valid_hex_128(&self.component_id)
            || !valid_event_type(&self.component_type)
            || self.component_version == 0
            || !valid_scope_id(&self.network_id)
            || !valid_scope_id(&self.tenant_id)
            || !valid_scope_id(&self.namespace_id)
            || !valid_sha256(&self.payload_sha256)
            || self.schema_refs.is_empty()
            || self.schema_refs.len() > 32
            || self.interface_refs.len() > 32
            || self.dependencies.len() > 128
            || self.required_capabilities.len() > 16
        {
            return Err("graph component manifest header is invalid".into());
        }
        self.contract_ref.validate()?;
        self.signer.validate_shape()?;

        let mut schemas = HashSet::new();
        for schema in &self.schema_refs {
            if schema.schema_id.trim().is_empty()
                || schema.schema_id.len() > 128
                || schema.version == 0
                || !valid_sha256(&schema.digest_sha256)
                || !schemas.insert((schema.schema_id.as_str(), schema.version))
            {
                return Err("graph component schema reference is invalid or duplicated".into());
            }
        }

        let mut interfaces = HashSet::new();
        for interface in &self.interface_refs {
            if interface.interface_id.trim().is_empty()
                || interface.interface_id.len() > 128
                || interface.version == 0
                || !valid_sha256(&interface.digest_sha256)
                || !interfaces.insert((interface.interface_id.as_str(), interface.version))
            {
                return Err("graph component interface reference is invalid or duplicated".into());
            }
        }

        let mut dependencies = HashSet::new();
        for dependency in &self.dependencies {
            if !valid_hex_128(&dependency.component_id)
                || dependency.component_id == self.component_id
                || !valid_sha256(&dependency.payload_sha256)
                || !dependencies.insert(dependency.component_id.as_str())
            {
                return Err("graph component dependency is invalid or duplicated".into());
            }
        }

        let mut capabilities = HashSet::new();
        for capability in &self.required_capabilities {
            if !valid_event_type(capability) || !capabilities.insert(capability) {
                return Err("graph component capability is invalid or duplicated".into());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GRAPH_EVENT: &str = include_str!("../../../fixtures/graph-event-envelope-v1.json");
    const GRAPH_SNAPSHOT: &str = include_str!("../../../fixtures/graph-snapshot-vector-v1.json");
    const GRAPH_CAPABILITY: &str = include_str!("../../../fixtures/graph-capability-v1.json");
    const GRAPH_COMPONENT_MANIFEST: &str =
        include_str!("../../../fixtures/graph-component-manifest-v1.json");

    #[test]
    fn parses_graph_event_with_explicit_partition_causality() {
        let event = GraphEventEnvelopeV1::from_json(GRAPH_EVENT).expect("valid graph event");
        assert_eq!(event.partition_id, "p-world-0001");
        assert_eq!(event.sequence, 42);
        assert_eq!(event.causal_parents.len(), 1);
        assert_eq!(event.causal_parents[0].partition_id, "p-world-0000");
    }

    #[test]
    fn rejects_same_partition_forward_causality_and_duplicate_parents() {
        let forward = GRAPH_EVENT.replace(
            "\"partition_id\": \"p-world-0000\", \"partition_epoch\": 2, \"sequence\": 19",
            "\"partition_id\": \"p-world-0001\", \"partition_epoch\": 3, \"sequence\": 42",
        );
        assert!(GraphEventEnvelopeV1::from_json(&forward).is_err());

        let duplicate = GRAPH_EVENT.replace(
            "\"sequence\": 19 }",
            "\"sequence\": 19 }, { \"partition_id\": \"p-world-0000\", \"partition_epoch\": 2, \"sequence\": 19 }",
        );
        assert!(GraphEventEnvelopeV1::from_json(&duplicate).is_err());
    }

    #[test]
    fn parses_sorted_snapshot_vector_and_rejects_duplicate_partitions() {
        let snapshot =
            GraphSnapshotVectorV1::from_json(GRAPH_SNAPSHOT).expect("valid snapshot vector");
        assert_eq!(snapshot.partitions.len(), 2);
        assert_eq!(snapshot.completeness, "complete");

        let duplicate = GRAPH_SNAPSHOT.replace(
            "\"partition_id\": \"p-world-0001\"",
            "\"partition_id\": \"p-world-0000\"",
        );
        assert!(GraphSnapshotVectorV1::from_json(&duplicate).is_err());
    }

    #[test]
    fn parses_scoped_capability_and_rejects_budget_or_scope_escalation() {
        let capability =
            GraphCapabilityV1::from_json(GRAPH_CAPABILITY).expect("valid graph capability");
        assert_eq!(capability.operations, vec!["graph.read", "graph.query"]);
        assert_eq!(capability.budgets.max_hops, 3);

        let excessive = GRAPH_CAPABILITY.replace("\"max_hops\": 3", "\"max_hops\": 9");
        assert!(GraphCapabilityV1::from_json(&excessive).is_err());

        let escalated = GRAPH_CAPABILITY.replace(
            "\"graph.read\", \"graph.query\"",
            "\"graph.read\", \"graph.admin\"",
        );
        assert!(GraphCapabilityV1::from_json(&escalated).is_err());
    }

    #[test]
    fn rejects_duplicate_keys_and_unknown_graph_envelope_fields() {
        let duplicate =
            GRAPH_EVENT.replace("\"sequence\": 42", "\"sequence\": 41, \"sequence\": 42");
        assert!(GraphEventEnvelopeV1::from_json(&duplicate).is_err());

        let unknown = GRAPH_SNAPSHOT.replace(
            "\"completeness\": \"complete\"",
            "\"completeness\": \"complete\", \"unbounded\": true",
        );
        assert!(GraphSnapshotVectorV1::from_json(&unknown).is_err());
    }

    #[test]
    fn parses_component_manifest_with_schema_interface_and_dependency_pins() {
        let manifest = GraphComponentManifestV1::from_json(GRAPH_COMPONENT_MANIFEST)
            .expect("valid component manifest");
        assert_eq!(manifest.component_type, "note.markdown");
        assert_eq!(manifest.schema_refs.len(), 1);
        assert_eq!(manifest.interface_refs.len(), 1);
        assert_eq!(manifest.dependencies.len(), 1);
        assert_eq!(manifest.required_capabilities[0], "artifact.read");
        assert_eq!(manifest.required_capabilities[1], "graph.read");
    }

    #[test]
    fn rejects_component_self_dependency_and_unknown_fields() {
        let self_dependency = GRAPH_COMPONENT_MANIFEST.replace(
            "44444444444444444444444444444444",
            "33333333333333333333333333333333",
        );
        assert!(GraphComponentManifestV1::from_json(&self_dependency).is_err());

        let unknown = GRAPH_COMPONENT_MANIFEST.replace(
            "\"created_at_unix_ms\": 1797960000000",
            "\"created_at_unix_ms\": 1797960000000, \"unbounded\": true",
        );
        assert!(GraphComponentManifestV1::from_json(&unknown).is_err());
    }

    #[test]
    fn signature_fixture_is_shape_only_and_never_claims_authentication() {
        let event = GraphEventEnvelopeV1::from_json(GRAPH_EVENT).expect("shape-valid fixture");
        assert!(event.signer.signature_base64url.chars().all(|ch| ch == 'A'));
        // No cryptographic verification is performed by this contract parser.
    }
}
