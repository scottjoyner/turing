import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  parseWorldPackageJson, parseWorldEventLogJson,
  validateWorldPackage, validateWorldEventLog
} from "./world-package.js";

const worldText = await readFile(new URL("../fixtures/world-package-v1.json", import.meta.url), "utf8");
const eventText = await readFile(new URL("../fixtures/world-events-v1.json", import.meta.url), "utf8");
const replayGolden = JSON.parse(await readFile(new URL("../fixtures/world-replay-result-v1.json", import.meta.url), "utf8"));
const world = parseWorldPackageJson(worldText);

test("accepts the versioned WorldPackage fixture and verifies every tile asset hash", async () => {
  assert.equal(world.world_id, "turing-demo-world");
  assert.equal(world.tiles.length, 4);
  assert.equal(world.tile_size_meters, 64);
  for (const tile of world.tiles) {
    const bytes = await readFile(new URL("../" + tile.asset_path, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), tile.content_sha256);
  }
});

test("rejects unsupported coordinate frames and invalid bounds", () => {
  const wrongFrame = JSON.parse(worldText); wrongFrame.coordinate_frame = "unknown";
  assert.throws(() => validateWorldPackage(wrongFrame), /header/);
  const inverted = JSON.parse(worldText); inverted.bounds.max_x = inverted.bounds.min_x;
  assert.throws(() => validateWorldPackage(inverted), /bounds/);
});

test("rejects duplicate tiles and out-of-bounds tile references", () => {
  const duplicate = JSON.parse(worldText); duplicate.tiles.push({...duplicate.tiles[0]});
  assert.throws(() => validateWorldPackage(duplicate), /duplicate/);
  const outside = JSON.parse(worldText); outside.tiles[0].x = 99;
  assert.throws(() => validateWorldPackage(outside), /outside/);
  const unsupportedLevel = JSON.parse(worldText); unsupportedLevel.tiles[0].level = 1;
  assert.throws(() => validateWorldPackage(unsupportedLevel), /tile entry/);
});

test("rejects unknown fields and duplicate JSON keys", () => {
  assert.throws(() => parseWorldPackageJson(worldText.replace('"world_id": "turing-demo-world"', '"world_id": "turing-demo-world", "world_id": "shadow"')), /duplicate/);
  const extra = JSON.parse(worldText); extra.admin = true;
  assert.throws(() => validateWorldPackage(extra), /fields/);
});

test("replays the event fixture to a deterministic final tile", () => {
  const result = parseWorldEventLogJson(eventText, world);
  assert.deepEqual({schema:"turing.world-replay-result.v1",world_id:result.world_id,event_count:result.event_count,camera_tile:result.camera_tile}, replayGolden);
  assert.deepEqual(parseWorldEventLogJson(eventText, world), result);
});

test("rejects event gaps, unsupported events and out-of-world replay", () => {
  const gap = JSON.parse(eventText); gap.events[1].seq = 4;
  assert.throws(() => validateWorldEventLog(gap, world), /contiguous/);
  const unknown = JSON.parse(eventText); unknown.events[0].type = "graph.write";
  assert.throws(() => validateWorldEventLog(unknown, world), /unsupported/);
  const outside = JSON.parse(eventText); outside.events = [{seq:0,type:"camera.move",dx:9,dz:0}];
  assert.throws(() => validateWorldEventLog(outside, world), /leaves world bounds/);
});

test("rejects an empty replay when the origin is outside world bounds", () => {
  const shifted = {...world, bounds: {min_x: 2, min_z: 2, max_x: 8, max_z: 8}, tiles: []};
  const empty = {schema:"turing.world-event-log.v1",world_id:world.world_id,events:[]};
  assert.throws(() => validateWorldEventLog(empty, shifted), /initial camera position/);
});

test("rejects event logs bound to another world", () => {
  const other = JSON.parse(eventText); other.world_id = "other-world";
  assert.throws(() => validateWorldEventLog(other, world), /another world/);
});
