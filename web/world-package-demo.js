import { parseWorldPackageJson, parseWorldEventLogJson } from "./world-package.js";
const $ = id => document.getElementById(id);
const canvas = $("package-world");
const ctx = canvas.getContext("2d");
async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
}
async function verifyAssets(world) {
  for (const tile of world.tiles) {
    const response = await fetch("../" + tile.asset_path, { cache: "no-store" });
    if (!response.ok) throw new Error("Tile asset fetch failed: " + tile.asset_path);
    if (await sha256Hex(await response.arrayBuffer()) !== tile.content_sha256)
      throw new Error("Tile asset SHA-256 mismatch: " + tile.asset_path);
  }
  return world.tiles.length;
}
function draw(world, camera) {
  const rect = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const width = rect.width, height = rect.height, b = world.bounds;
  const columns = b.max_x - b.min_x, rows = b.max_z - b.min_z;
  const cell = Math.min((width - 64) / columns, (height - 64) / rows);
  const ox = (width - columns * cell) / 2, oy = (height - rows * cell) / 2;
  ctx.fillStyle = "#101a27"; ctx.fillRect(0, 0, width, height);
  for (const tile of world.tiles) {
    const x = ox + (tile.x - b.min_x) * cell, y = oy + (tile.z - b.min_z) * cell;
    ctx.fillStyle = "#29475b"; ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    ctx.strokeStyle = "#7894a8"; ctx.strokeRect(x, y, cell, cell);
  }
  const cx = ox + (camera.x - b.min_x + .5) * cell, cy = oy + (camera.z - b.min_z + .5) * cell;
  ctx.fillStyle = "#f0bd71"; ctx.beginPath(); ctx.arc(cx, cy, Math.max(5, cell * .18), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#fff1d6"; ctx.lineWidth = 2; ctx.stroke();
}
async function main() {
  try {
    const [wr, er] = await Promise.all([
      fetch("../fixtures/world-package-v1.json", { cache: "no-store" }),
      fetch("../fixtures/world-events-v1.json", { cache: "no-store" })
    ]);
    if (!wr.ok || !er.ok) throw new Error("Fixture fetch failed");
    const [wt, et] = await Promise.all([wr.text(), er.text()]);
    const world = parseWorldPackageJson(wt), replay = parseWorldEventLogJson(et, world);
    const verified = await verifyAssets(world);
    $("status").textContent = "● PACKAGE VERIFIED";
    $("world-id").textContent = "world: " + world.world_id;
    $("replay-state").textContent = "replay: deterministic";
    $("tile-count").textContent = world.tiles.length;
    $("asset-count").textContent = verified + "/" + world.tiles.length;
    $("event-count").textContent = replay.event_count;
    $("camera-tile").textContent = replay.camera_tile.x + ", " + replay.camera_tile.z;
    $("detail").textContent = "Manifest validated. Every referenced tile asset matched SHA-256. Replaying " +
      replay.event_count + " ordered events ended at tile (" + replay.camera_tile.x + ", " + replay.camera_tile.z + ").";
    draw(world, replay.camera_tile);
    window.addEventListener("resize", () => draw(world, replay.camera_tile));
  } catch (error) {
    $("status").textContent = "● VALIDATION FAILED";
    $("status").style.color = "#e18b8b";
    $("detail").textContent = error instanceof Error ? error.message : String(error);
  }
}
main();
