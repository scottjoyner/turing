import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelClient } from "./kernel-client.js";
function harness(timeout = 1000) {
  const workers = [];
  const client = new KernelClient(() => {
    const w = {postMessage(m) { this.request = m; }, terminate() { this.dead = true; }};
    workers.push(w); return w;
  }, timeout);
  return {client, workers};
}
test("kernel routes a single versioned request and rejects concurrent work", async () => {
  const {client, workers} = harness();
  const p = client.replay("{}", "{}");
  await assert.rejects(client.replay("{}", "{}"), /busy/);
  const w = workers[0];
  assert.equal(w.request.version, 1);
  w.onmessage({data:{id:w.request.id,ok:true,result:{x:2}}});
  assert.deepEqual(await p, {x:2});
  client.cancel();
});
test("kernel cancels and recreates worker", async () => {
  const {client, workers} = harness();
  const p = client.replay("{}", "{}");
  client.cancel();
  await assert.rejects(p, /cancelled/);
  assert.equal(workers[0].dead, true);
  const q = client.replay("{}", "{}");
  workers[1].onmessage({data:{id:workers[1].request.id,ok:true,result:42}});
  assert.equal(await q,42);
  client.cancel();
});
test("kernel rejects oversized input before allocating a worker", async () => {
  const {client, workers} = harness();
  await assert.rejects(client.replay("x".repeat(1048577), "{}"), /budget/);
  assert.equal(workers.length,0);
});
test("kernel timeout terminates the guest", async () => {
  const {client, workers} = harness(10);
  await assert.rejects(client.replay("{}", "{}"), /timeout/);
  assert.equal(workers[0].dead,true);
});

test("batch routes bounded requests and rejects busy or oversized work", async () => {
  const {client, workers} = harness();
  await assert.rejects(client.batch("x".repeat(8388609)), /budget/);
  assert.equal(workers.length,0);
  const p = client.batch('{"jobs":[],"cancel":[]}');
  assert.equal(workers[0].request.op,"kernel.batch");
  await assert.rejects(client.replay("{}", "{}"), /busy/);
  client.cancel();
  await assert.rejects(p, /cancelled/);
});
