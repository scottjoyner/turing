import { assertNoDuplicateJsonKeys } from "./sensorgraph-evidence.js";

const PACKAGE_FIELDS = ["schema", "world_id", "coordinate_frame", "tile_size_meters", "bounds", "tiles"];
const BOUNDS_FIELDS = ["min_x", "min_z", "max_x", "max_z"];
const EVENT_LOG_FIELDS = ["schema", "world_id", "events"];
const HEX = /^[0-9a-f]{64}$/;
const WORLD_ID = /^[a-z][a-z0-9-]{0,63}$/;
const MAX_PACKAGE_BYTES = 1024 * 1024;
const MAX_EVENT_BYTES = 4 * 1024 * 1024;

function exactKeys(value, expected, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join("|") !== [...expected].sort().join("|")) {
    throw new TypeError(label + " fields do not match the v1 contract");
  }
}
function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}
function parseStrictJson(text, maxBytes, label) {
  if (typeof text !== "string" || text.length === 0 ||
      new TextEncoder().encode(text).length > maxBytes) {
    throw new TypeError(label + " JSON is empty or exceeds its byte limit");
  }
  assertNoDuplicateJsonKeys(text);
  return JSON.parse(text);
}

export function validateWorldPackage(item) {
  exactKeys(item, PACKAGE_FIELDS, "WorldPackage");
  if (item.schema !== "turing.world-package.v1" ||
      typeof item.world_id !== "string" || !WORLD_ID.test(item.world_id) ||
      item.coordinate_frame !== "right-handed-y-up-meters" ||
      typeof item.tile_size_meters !== "number" || !Number.isFinite(item.tile_size_meters) ||
      item.tile_size_meters <= 0 || item.tile_size_meters > 4096) {
    throw new TypeError("WorldPackage header is invalid");
  }
  exactKeys(item.bounds, BOUNDS_FIELDS, "WorldPackage bounds");
  const b = item.bounds;
  if (![b.min_x, b.min_z, b.max_x, b.max_z].every(Number.isSafeInteger) ||
      b.min_x >= b.max_x || b.min_z >= b.max_z) {
    throw new TypeError("WorldPackage bounds are invalid");
  }
  if (!Array.isArray(item.tiles) || item.tiles.length > 4096) {
    throw new TypeError("WorldPackage tile list exceeds its bound");
  }
  const seen = new Set();
  for (const tile of item.tiles) {
    exactKeys(tile, ["level", "x", "z", "asset_path", "content_sha256"], "WorldPackage tile");
    if (!integer(tile.level, 0, 0) || !Number.isSafeInteger(tile.x) ||
        !Number.isSafeInteger(tile.z) || !HEX.test(tile.content_sha256) ||
        tile.asset_path !== "assets/tiles/" + tile.content_sha256 + ".json") {
      throw new TypeError("WorldPackage tile entry is invalid");
    }
    if (tile.x < b.min_x || tile.x >= b.max_x || tile.z < b.min_z || tile.z >= b.max_z) {
      throw new TypeError("WorldPackage tile lies outside declared bounds");
    }
    const key = tile.level + ":" + tile.x + ":" + tile.z;
    if (seen.has(key)) throw new TypeError("WorldPackage contains duplicate tile keys");
    seen.add(key);
  }
  return Object.freeze({
    ...item,
    bounds: Object.freeze({ ...b }),
    tiles: Object.freeze(item.tiles.map(tile => Object.freeze({ ...tile })))
  });
}

export function parseWorldPackageJson(text) {
  return validateWorldPackage(parseStrictJson(text, MAX_PACKAGE_BYTES, "WorldPackage"));
}

export function validateWorldEventLog(log, worldPackage) {
  worldPackage = validateWorldPackage(worldPackage);
  exactKeys(log, EVENT_LOG_FIELDS, "World event log");
  if (log.schema !== "turing.world-event-log.v1" ||
      log.world_id !== worldPackage.world_id ||
      !Array.isArray(log.events) || log.events.length > 100000) {
    throw new TypeError("World event log header is invalid or references another world");
  }
  let x = 0, z = 0;
  if (x < worldPackage.bounds.min_x || x >= worldPackage.bounds.max_x ||
      z < worldPackage.bounds.min_z || z >= worldPackage.bounds.max_z) {
    throw new RangeError("initial camera position leaves world bounds");
  }
  for (let index = 0; index < log.events.length; index++) {
    const event = log.events[index];
    if (!event || typeof event !== "object" || Array.isArray(event) ||
        !Number.isSafeInteger(event.seq) || event.seq !== index) {
      throw new TypeError("World event sequence must be contiguous from zero");
    }
    if (event.type === "camera.move") {
      exactKeys(event, ["seq", "type", "dx", "dz"], "camera.move event");
      if (!integer(event.dx, -1024, 1024) || !integer(event.dz, -1024, 1024)) {
        throw new TypeError("camera.move delta is outside its bounds");
      }
      x += event.dx;
      z += event.dz;
    } else if (event.type === "camera.reset") {
      exactKeys(event, ["seq", "type"], "camera.reset event");
      x = 0;
      z = 0;
    } else {
      throw new TypeError("unsupported world event type");
    }
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) ||
        x < worldPackage.bounds.min_x || x >= worldPackage.bounds.max_x ||
        z < worldPackage.bounds.min_z || z >= worldPackage.bounds.max_z) {
      throw new RangeError("replayed camera position leaves world bounds");
    }
  }
  return Object.freeze({ world_id: log.world_id, event_count: log.events.length, camera_tile: Object.freeze({ x, z }) });
}

export function parseWorldEventLogJson(text, worldPackage) {
  const log = parseStrictJson(text, MAX_EVENT_BYTES, "World event log");
  return validateWorldEventLog(log, worldPackage);
}
