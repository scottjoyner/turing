//! Versioned bias-overlay contract for cache-stable agent context.
//!
//! Bias overlays are advisory working-knowledge records with evidence and
//! lifecycle metadata. They are not authority, not authentication, and not
//! proof that a claim is true. Destructive/path/custody actions still require
//! live admission checks.

use crate::parse_strict_json;
use serde::Deserialize;
use std::collections::HashSet;

const MAX_OVERLAY_BYTES: usize = 64 * 1024;
const MAX_RECORDS: usize = 64;
const MAX_EVIDENCE: usize = 16;
const MAX_ID_LEN: usize = 128;
const MAX_TEXT_LEN: usize = 512;
const MAX_NOTE_LEN: usize = 1024;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum BiasStatus {
    Active,
    Superseded,
    Retracted,
    Expired,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum BiasOutcome {
    Confirm,
    Contradict,
    Neutral,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct BiasEvidenceV1 {
    pub observed_at_unix_ms: u64,
    pub source: String,
    pub outcome: BiasOutcome,
    pub note: String,
}

impl BiasEvidenceV1 {
    fn validate(&self) -> Result<(), String> {
        if !valid_text(&self.source, MAX_ID_LEN) || self.note.len() > MAX_NOTE_LEN {
            return Err("bias evidence is invalid".into());
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct BiasRecordV1 {
    pub bias_id: String,
    pub subject: String,
    pub claim: String,
    pub scope: String,
    pub confidence: f64,
    pub status: BiasStatus,
    pub support_count: u32,
    pub contradict_count: u32,
    pub last_confirmed_at_unix_ms: u64,
    pub last_contradicted_at_unix_ms: u64,
    pub ttl_seconds: u32,
    pub supersedes: Option<String>,
    pub evidence: Vec<BiasEvidenceV1>,
}

impl BiasRecordV1 {
    fn validate(&self) -> Result<(), String> {
        if !valid_id(&self.bias_id)
            || !valid_text(&self.subject, MAX_TEXT_LEN)
            || !valid_text(&self.claim, MAX_NOTE_LEN)
            || !valid_text(&self.scope, MAX_TEXT_LEN)
            || !self.confidence.is_finite()
            || !(0.0..=1.0).contains(&self.confidence)
            || self.evidence.len() > MAX_EVIDENCE
        {
            return Err("bias record is invalid".into());
        }
        if let Some(supersedes) = &self.supersedes {
            if !valid_id(supersedes) || supersedes == &self.bias_id {
                return Err("bias supersedes reference is invalid".into());
            }
        }
        for evidence in &self.evidence {
            evidence.validate()?;
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct BiasOverlayV1 {
    pub schema: String,
    pub overlay_id: String,
    pub generated_at_unix_ms: u64,
    pub session_id: Option<String>,
    pub records: Vec<BiasRecordV1>,
}

impl BiasOverlayV1 {
    pub fn from_json(text: &str) -> Result<Self, String> {
        if text.is_empty() || text.len() > MAX_OVERLAY_BYTES {
            return Err("bias overlay is empty or exceeds its byte limit".into());
        }
        let value = parse_strict_json(text)?;
        let overlay: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        overlay.validate()?;
        Ok(overlay)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema != "turing.bias-overlay.v1"
            || !valid_id(&self.overlay_id)
            || self.records.len() > MAX_RECORDS
        {
            return Err("bias overlay header is invalid".into());
        }
        if let Some(session_id) = &self.session_id {
            if !valid_text(session_id, MAX_ID_LEN) {
                return Err("bias overlay session_id is invalid".into());
            }
        }
        let mut seen = HashSet::new();
        for record in &self.records {
            record.validate()?;
            if !seen.insert(record.bias_id.as_str()) {
                return Err("duplicate bias_id".into());
            }
        }
        Ok(())
    }
}

fn valid_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= MAX_ID_LEN
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._:-".contains(byte))
}

fn valid_text(value: &str, max: usize) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && value.len() <= max && !value.chars().any(char::is_control)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = include_str!("../../../fixtures/bias-overlay-v1.json");

    #[test]
    fn parses_bias_overlay_fixture() {
        let overlay = BiasOverlayV1::from_json(FIXTURE).expect("valid overlay");
        assert_eq!(overlay.records.len(), 2);
        assert_eq!(overlay.records[1].supersedes.as_deref(), Some("b-0039"));
    }

    #[test]
    fn rejects_duplicate_bias_ids_and_self_supersede() {
        let duplicate = FIXTURE.replace("\"bias_id\": \"b-0051\"", "\"bias_id\": \"b-0042\"");
        assert!(BiasOverlayV1::from_json(&duplicate).is_err());

        let self_sup = FIXTURE.replace("\"supersedes\": \"b-0039\"", "\"supersedes\": \"b-0051\"");
        assert!(BiasOverlayV1::from_json(&self_sup).is_err());
    }

    #[test]
    fn rejects_invalid_confidence_and_unknown_fields() {
        let bad = FIXTURE.replace("\"confidence\": 0.93", "\"confidence\": 1.5");
        assert!(BiasOverlayV1::from_json(&bad).is_err());

        let unknown = FIXTURE.replace(
            "\"session_id\": \"sess-demo\",",
            "\"session_id\": \"sess-demo\", \"surprise\": true,",
        );
        assert!(BiasOverlayV1::from_json(&unknown).is_err());
    }
}
