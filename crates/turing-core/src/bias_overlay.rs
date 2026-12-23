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

    /// Select active, non-expired records relevant to `scope`, ranked by
    /// effective confidence (confidence * recency decay). Deterministic.
    pub fn select(&self, scope: &str, now_unix_ms: u64, limit: usize) -> Vec<&BiasRecordV1> {
        let mut rows: Vec<(&BiasRecordV1, f64)> = self
            .records
            .iter()
            .filter(|record| record.status == BiasStatus::Active)
            .filter(|record| record.matches_scope(scope))
            .filter_map(|record| {
                let score = record.effective_confidence(now_unix_ms)?;
                (score > 0.0).then_some((record, score))
            })
            .collect();
        rows.sort_by(|(a, ascore), (b, bscore)| {
            bscore
                .total_cmp(ascore)
                .then_with(|| {
                    b.last_confirmed_at_unix_ms
                        .cmp(&a.last_confirmed_at_unix_ms)
                })
                .then_with(|| a.bias_id.cmp(&b.bias_id))
        });
        rows.into_iter()
            .take(limit)
            .map(|(record, _)| record)
            .collect()
    }

    /// Render a compact overlay block for prompt injection at turn tail.
    pub fn render_overlay(&self, scope: &str, now_unix_ms: u64, limit: usize) -> String {
        let selected = self.select(scope, now_unix_ms, limit);
        let mut out =
            String::from("## Current Bias Overlay (advisory; verify before destructive use)\n");
        if selected.is_empty() {
            out.push_str("- (no active bias records for scope)\n");
            return out;
        }
        for record in selected {
            let score = record.effective_confidence(now_unix_ms).unwrap_or(0.0);
            out.push_str(&format!(
                "- [{} conf={:.2} scope={}] {}\n",
                record.bias_id, score, record.scope, record.claim
            ));
            if let Some(supersedes) = &record.supersedes {
                out.push_str(&format!("  supersedes: {supersedes}\n"));
            }
        }
        out
    }
}

impl BiasRecordV1 {
    /// Apply an observation to produce an updated record (append-only correction).
    /// Confirm increases confidence slightly; contradict decreases and can supersede.
    pub fn apply_evidence(
        &self,
        evidence: BiasEvidenceV1,
        now_unix_ms: u64,
    ) -> Result<Self, String> {
        evidence.validate()?;
        let mut next = self.clone();
        next.evidence.push(evidence.clone());
        if next.evidence.len() > MAX_EVIDENCE {
            let drop = next.evidence.len() - MAX_EVIDENCE;
            next.evidence.drain(0..drop);
        }
        match evidence.outcome {
            BiasOutcome::Confirm => {
                next.support_count = next.support_count.saturating_add(1);
                next.last_confirmed_at_unix_ms = now_unix_ms;
                next.confidence = (next.confidence + (1.0 - next.confidence) * 0.1).clamp(0.0, 1.0);
                if next.status == BiasStatus::Expired {
                    next.status = BiasStatus::Active;
                }
            }
            BiasOutcome::Contradict => {
                next.contradict_count = next.contradict_count.saturating_add(1);
                next.last_contradicted_at_unix_ms = now_unix_ms;
                next.confidence = (next.confidence * 0.5).clamp(0.0, 1.0);
                if next.confidence < 0.25 {
                    next.status = BiasStatus::Superseded;
                }
            }
            BiasOutcome::Neutral => {}
        }
        next.validate()?;
        Ok(next)
    }

    /// Fold an append-only evidence stream into current record state.
    pub fn apply_evidence_stream<I>(&self, events: I) -> Result<Self, String>
    where
        I: IntoIterator<Item = (BiasEvidenceV1, u64)>,
    {
        let mut next = self.clone();
        for (evidence, now_unix_ms) in events {
            next = next.apply_evidence(evidence, now_unix_ms)?;
        }
        Ok(next)
    }

    fn matches_scope(&self, scope: &str) -> bool {
        scope.is_empty()
            || self.scope == scope
            || scope.starts_with(&self.scope)
            || self.scope.starts_with(scope)
    }

    /// Confidence adjusted by age/ttl. Returns None when expired/invalid.
    fn effective_confidence(&self, now_unix_ms: u64) -> Option<f64> {
        if !self.confidence.is_finite() || !(0.0..=1.0).contains(&self.confidence) {
            return None;
        }
        let anchor = self
            .last_confirmed_at_unix_ms
            .max(self.last_contradicted_at_unix_ms);
        if self.ttl_seconds == 0 {
            return Some(self.confidence);
        }
        let age_ms = now_unix_ms.saturating_sub(anchor);
        let ttl_ms = u64::from(self.ttl_seconds) * 1000;
        if age_ms >= ttl_ms {
            return None;
        }
        let decay = 1.0 - (age_ms as f64 / ttl_ms as f64);
        Some((self.confidence * decay).clamp(0.0, 1.0))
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
    fn applies_confirm_and_contradict_as_self_correction() {
        let overlay = BiasOverlayV1::from_json(FIXTURE).expect("valid overlay");
        let mut record = overlay.records[0].clone();
        let confirm = BiasEvidenceV1 {
            observed_at_unix_ms: 1_798_761_700_000,
            source: "test".into(),
            outcome: BiasOutcome::Confirm,
            note: "worked".into(),
        };
        let confirmed = record
            .apply_evidence(confirm, 1_798_761_700_000)
            .expect("confirm");
        assert!(confirmed.confidence >= record.confidence);
        assert_eq!(confirmed.support_count, record.support_count + 1);

        let contradict = BiasEvidenceV1 {
            observed_at_unix_ms: 1_798_761_800_000,
            source: "test".into(),
            outcome: BiasOutcome::Contradict,
            note: "failed".into(),
        };
        record = confirmed.clone();
        let mut corrected = record.clone();
        for _ in 0..4 {
            corrected = corrected
                .apply_evidence(contradict.clone(), 1_798_761_800_000)
                .expect("contradict");
        }
        assert!(corrected.confidence < confirmed.confidence);
        assert_eq!(corrected.status, BiasStatus::Superseded);
    }

    #[test]
    fn selects_active_records_by_scope_and_decay() {
        let overlay = BiasOverlayV1::from_json(FIXTURE).expect("valid overlay");
        let now = 1_798_761_700_000u64; // 100s after generation
        let selected = overlay.select("host:x1-370/build", now, 10);
        assert_eq!(selected.len(), 1);
        assert_eq!(selected[0].bias_id, "b-0042");

        let rendered = overlay.render_overlay("host:x1-370/build", now, 10);
        assert!(rendered.contains("Current Bias Overlay"));
        assert!(rendered.contains("b-0042"));
        assert!(!rendered.contains("b-0051"));

        // expired by ttl
        let expired_now = 1_798_761_600_000u64 + (2_592_000u64 * 1000) + 1;
        assert!(overlay
            .select("host:x1-370/build", expired_now, 10)
            .is_empty());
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
