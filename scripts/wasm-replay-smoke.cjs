const assert = require("node:assert/strict");
const fs = require("node:fs");
const { replay_world } = require("../crates/turing-core/pkg/turing_core.js");
const read = name => fs.readFileSync("fixtures/" + name, "utf8");
const world = read("world-package-v1.json");
const events = read("world-events-v1.json");
assert.deepEqual(JSON.parse(replay_world(world, events)), JSON.parse(read("world-replay-result-v1.json")));
assert.throws(() => replay_world('{"schema":"x","schema":"y"}', events));
assert.throws(() => replay_world(world, events.replace('"seq": 1', '"seq": 99')));
console.log("WASM replay: golden and two negative controls PASS");
const {replay_batch} = require("../crates/turing-core/pkg/turing_core.js");
const job = id => ({id,world,events});
const input = JSON.stringify({jobs:[job(3),job(1),{id:2,world:"{}",events:"{}"},job(4)],cancel:[1]});
const golden = JSON.parse(read("world-replay-result-v1.json"));
const expected = {schema:"turing.kernel-batch-result.v1",receipts:[
  {id:1,status:"cancelled"},
  {id:3,status:"completed",result:golden},
  {id:2,status:"failed",error:"invalid replay"},
  {id:4,status:"completed",result:golden}
]};
assert.deepEqual(JSON.parse(replay_batch(input)),expected);
assert.equal(replay_batch(input),replay_batch(input));
for (const batch of [
  {jobs:[job(1),job(1)],cancel:[]},
  {jobs:[job(1)],cancel:[9]},
  {jobs:[job(1)],cancel:[1,1]},
  {jobs:Array.from({length:9},(_,i)=>job(i+1)),cancel:[]},
  {jobs:[job(0)],cancel:[]}
]) assert.throws(()=>replay_batch(JSON.stringify(batch)));
assert.throws(()=>replay_batch("x".repeat(8388609)));
console.log("WASM batch: deterministic golden, six negative controls PASS");
