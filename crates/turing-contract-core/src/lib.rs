//! POC 002A: structural contract admission only. NOT cryptographic authentication.
#![forbid(unsafe_code)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ComponentManifest<'a> {
    pub schema: u16,
    pub component_id: &'a str,
    pub generation: u64,
    pub issuer: &'a str,
    pub audience: &'a str,
    pub graph_namespace: &'a str,
    pub graph_revision: u64,
    pub capabilities: &'a [&'a str],
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Policy<'a> {
    pub audience: &'a str,
    pub minimum_generation: u64,
    pub allowed_capabilities: &'a [&'a str],
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Reject {
    Schema, Identity, Audience, Generation, Graph, Capability, Bounds,
}
pub fn validate(m: &ComponentManifest<'_>, p: &Policy<'_>) -> Result<(), Reject> {
    if m.schema != 1 { return Err(Reject::Schema); }
    if m.component_id.is_empty() || m.issuer.is_empty() ||
       m.component_id.len() > 128 || m.issuer.len() > 128 {
        return Err(Reject::Identity);
    }
    if m.audience != p.audience { return Err(Reject::Audience); }
    if m.generation < p.minimum_generation { return Err(Reject::Generation); }
    if m.graph_namespace.is_empty() || m.graph_namespace.len() > 128 ||
       m.graph_revision == 0 { return Err(Reject::Graph); }
    if m.capabilities.len() > 32 { return Err(Reject::Bounds); }
    for capability in m.capabilities {
        if capability.is_empty() || capability.len() > 128 {
            return Err(Reject::Bounds);
        }
        if !p.allowed_capabilities.contains(capability) {
            return Err(Reject::Capability);
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn manifest() -> ComponentManifest<'static> {
        ComponentManifest { schema: 1, component_id: "renderer", generation: 4,
            issuer: "node-a", audience: "world-a", graph_namespace: "world-a",
            graph_revision: 2, capabilities: &["graph.read"] }
    }
    fn policy() -> Policy<'static> {
        Policy { audience: "world-a", minimum_generation: 4,
            allowed_capabilities: &["graph.read"] }
    }
    #[test] fn accepts_valid_structure() { assert_eq!(validate(&manifest(), &policy()), Ok(())); }
    #[test] fn rejects_unknown_schema() { let mut m=manifest(); m.schema=2; assert_eq!(validate(&m,&policy()),Err(Reject::Schema)); }
    #[test] fn rejects_rollback() { let mut m=manifest(); m.generation=3; assert_eq!(validate(&m,&policy()),Err(Reject::Generation)); }
    #[test] fn rejects_wrong_audience() { let mut m=manifest(); m.audience="world-b"; assert_eq!(validate(&m,&policy()),Err(Reject::Audience)); }
    #[test] fn rejects_capability_escalation() { let mut m=manifest(); m.capabilities=&["graph.write"]; assert_eq!(validate(&m,&policy()),Err(Reject::Capability)); }
    #[test] fn rejects_missing_graph_pin() { let mut m=manifest(); m.graph_revision=0; assert_eq!(validate(&m,&policy()),Err(Reject::Graph)); }
    #[test] fn rejects_unbounded_capabilities() { let m=ComponentManifest { capabilities: &["a";33], ..manifest() }; assert_eq!(validate(&m,&policy()),Err(Reject::Bounds)); }
}

// Canonical encoding is structurally bounded but not cryptographically authenticated.
pub mod canonical;

pub mod auth;

pub mod generation_store;

pub mod admission;

pub mod decision;

pub mod host_admission;
