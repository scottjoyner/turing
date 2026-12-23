//! Local reference policy registry. No signature or ledger verification.
use crate::graph::GraphContractRefV1;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, PartialEq, Eq)]
pub enum PolicyDecision {
    Deny,
    Indeterminate,
    MatchUnauthenticated,
}

#[derive(Default)]
pub struct ContractRegistry {
    records: BTreeMap<(String, String), (GraphContractRefV1, BTreeSet<String>)>,
    available: bool,
}

impl ContractRegistry {
    pub fn new() -> Self {
        Self {
            available: true,
            ..Self::default()
        }
    }

    pub fn set_available(&mut self, available: bool) {
        self.available = available;
    }

    pub fn publish(
        &mut self,
        reference: GraphContractRefV1,
        signers: BTreeSet<String>,
    ) -> Result<(), String> {
        reference.validate()?;
        if signers.is_empty() || signers.iter().any(|s| s.trim().is_empty() || s.len() > 256) {
            return Err("invalid signer policy".into());
        }
        let key = (reference.registry_id.clone(), reference.contract_id.clone());
        if self
            .records
            .get(&key)
            .is_some_and(|(old, _)| old.version >= reference.version)
        {
            return Err("nonmonotonic contract version".into());
        }
        self.records.insert(key, (reference, signers));
        Ok(())
    }

    pub fn resolve(&self, reference: &GraphContractRefV1, signer: &str) -> PolicyDecision {
        if !self.available {
            return PolicyDecision::Indeterminate;
        }
        let key = (reference.registry_id.clone(), reference.contract_id.clone());
        match self.records.get(&key) {
            Some((current, signers)) if current == reference && signers.contains(signer) => {
                PolicyDecision::MatchUnauthenticated
            }
            _ => PolicyDecision::Deny,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn policy_match_never_authenticates() {
        let mut registry = ContractRegistry::new();
        let mut reference = GraphContractRefV1 {
            registry_id: "local".into(),
            contract_id: "world".into(),
            version: 1,
            digest_sha256: "a".repeat(64),
        };
        registry
            .publish(reference.clone(), BTreeSet::from(["a".into()]))
            .unwrap();
        assert_eq!(
            registry.resolve(&reference, "a"),
            PolicyDecision::MatchUnauthenticated
        );
        assert_eq!(registry.resolve(&reference, "b"), PolicyDecision::Deny);
        assert!(registry
            .publish(reference.clone(), BTreeSet::from(["b".into()]))
            .is_err());
        let old = reference.clone();
        reference.version = 2;
        registry
            .publish(reference.clone(), BTreeSet::from(["b".into()]))
            .unwrap();
        assert_eq!(registry.resolve(&old, "a"), PolicyDecision::Deny);
        assert_eq!(registry.resolve(&reference, "a"), PolicyDecision::Deny);
        registry.set_available(false);
        assert_eq!(
            registry.resolve(&reference, "b"),
            PolicyDecision::Indeterminate
        );
    }
}
