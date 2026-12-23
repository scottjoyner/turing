import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {verifySensorGraphEvidenceJson} from "./sensorgraph-evidence.js";
const fixture = await readFile(new URL("../fixtures/sensorgraft-strata-source-evidence-v1.json", import.meta.url), "utf8");

test("accepts Magnitude's exact SensorGraft v1 golden receipt", async () => {
  const result = await verifySensorGraphEvidenceJson(fixture);
  assert.equal(result.integrity, "receipt-valid");
  assert.equal(result.authenticity, "unverified");
  assert.equal(result.evidence_receipt, "ce5256dac7d4a494fe432825f4c220ed4010bd0c765ffddd04c711141dc5a89f");
});
test("rejects changed values and false trust elevation", async () => {
  const changed = JSON.parse(fixture); changed.value = 4;
  await assert.rejects(verifySensorGraphEvidenceJson(JSON.stringify(changed)), /receipt mismatch/);
  const elevated = JSON.parse(fixture); elevated.trust = "authenticated";
  await assert.rejects(verifySensorGraphEvidenceJson(JSON.stringify(elevated)), /trust label/);
});

test("rejects duplicate keys, unknown fields and oversized input", async () => {
  await assert.rejects(verifySensorGraphEvidenceJson(fixture.replace('"value": 3', '"value": 3, "value": 3')), /duplicate/);
  const extra = JSON.parse(fixture); extra.authority = "trusted";
  await assert.rejects(verifySensorGraphEvidenceJson(JSON.stringify(extra)), /fields/);
  await assert.rejects(verifySensorGraphEvidenceJson(" ".repeat(8193)), /8192/);
});

test("rejects malformed hex and namespace values", async () => {
  const badHex = JSON.parse(fixture); badHex.snapshot_id = "A".repeat(64);
  await assert.rejects(verifySensorGraphEvidenceJson(JSON.stringify(badHex)), /lowercase SHA-256/);
  const badNamespace = JSON.parse(fixture); badNamespace.namespace = "../private";
  await assert.rejects(verifySensorGraphEvidenceJson(JSON.stringify(badNamespace)), /bounds/);
});
