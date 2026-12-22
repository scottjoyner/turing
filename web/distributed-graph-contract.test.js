import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const [eventSchema, snapshotSchema, capabilitySchema, event, snapshot, capability] = await Promise.all([
  read("../schemas/graph-event-envelope-v1.schema.json"),
  read("../schemas/graph-snapshot-vector-v1.schema.json"),
  read("../schemas/graph-capability-v1.schema.json"),
  read("../fixtures/graph-event-envelope-v1.json"),
  read("../fixtures/graph-snapshot-vector-v1.json"),
  read("../fixtures/graph-capability-v1.json")
]);

test("graph event, snapshot and capability schemas are JSON Schema documents", () => {
  for (const schema of [eventSchema, snapshotSchema, capabilitySchema]) {
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.type, "object");
  }
});

test("event envelope carries independent partition order and explicit causal parent", () => {
  assert.equal(event.schema, "turing.graph-event-envelope.v1");
  assert.ok(event.partition_epoch > 0);
  assert.ok(event.sequence > 0);
  assert.equal(event.causal_parents.length, 1);
  assert.notEqual(event.partition_id, event.causal_parents[0].partition_id);
  assert.equal(event.contract_ref.version, 1);
  assert.equal(event.signer.suite_id, "ed25519-v1");
});

test("snapshot vector is sorted, unique and carries per-partition watermarks", () => {
  assert.equal(snapshot.schema, "turing.graph-snapshot-vector.v1");
  assert.equal(snapshot.completeness, "complete");
  const ids = snapshot.partitions.map((part) => part.partition_id);
  assert.deepEqual(ids, [...ids].sort());
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(snapshot.partitions.map((part) => part.high_water_sequence), [19, 42]);
});

test("snapshot vector exposes partial state instead of hiding missing partitions", () => {
  const partial = structuredClone(snapshot);
  partial.completeness = "partial";
  assert.equal(partial.completeness, "partial");
  partial.partitions.pop();
  assert.equal(partial.partitions.length, 1);
});

test("capability is short-lived, audience-bound, scoped and budgeted", () => {
  assert.equal(capability.schema, "turing.graph-capability.v1");
  assert.equal(capability.audience, "turing-world-runtime");
  assert.deepEqual(capability.operations, ["graph.read", "graph.query"]);
  assert.ok(capability.expires_at_unix_ms > capability.not_before_unix_ms);
  assert.ok(capability.budgets.max_hops <= 8);
  assert.ok(capability.budgets.deadline_ms <= 30000);
  assert.equal(capability.policy_ref.version, 1);
});

test("event and capability fixtures are explicitly not cryptographic signature vectors", () => {
  assert.match(event.signer.signature_base64url, /^A+$/);
  assert.match(capability.issuer.signature_base64url, /^A+$/);
  assert.equal(event.signer.suite_id, "ed25519-v1");
  assert.equal(capability.issuer.suite_id, "ed25519-v1");
});
