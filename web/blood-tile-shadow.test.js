import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {activeTileKeys} from "./world.js";
import {loadBloodTileShadow,reviewTileNeighborhood} from "./blood-tile-shadow.js";
const bytes=fs.readFileSync(new URL("./fixtures/blood-tileprobe.wasm",import.meta.url));
test("pinned Blood WASM matches actual Turing neighborhood",async()=>{
  const shadow=await loadBloodTileShadow(bytes);
  let cases=0,keys=0;
  for(const x of [-1000000,-9,0,17,1000000])for(const z of [-1000000,-3,0,19,1000000])for(const r of [0,1,3,8,16,32]){
    const result=reviewTileNeighborhood(x,z,r,shadow);
    assert.deepEqual(result.keys,activeTileKeys(x,z,r));
    assert.equal(result.evidence.status,"MATCH");
    assert.equal(result.evidence.execution_authorized,false);
    assert.equal(result.evidence.verdict_reuse_authorized,false);
    cases++;keys+=result.keys.length;
  }
  assert.equal(cases,150);assert.equal(keys,141550);
});
test("unavailable, mismatch and throw preserve authoritative result",()=>{
  const ref=activeTileKeys(2,-3,3);
  for(const [shadow,status] of [[null,"UNAVAILABLE"],[{tile_x:()=>999,tile_z:()=>0},"MISMATCH"],[{tile_x:()=>{throw Error("trap")}},"ERROR"]]){
    const r=reviewTileNeighborhood(2,-3,3,shadow);
    assert.deepEqual(r.keys,ref);assert.equal(r.evidence.status,status);
    assert.equal(r.evidence.execution_authorized,false);assert.equal(r.evidence.verdict_reuse_authorized,false);
  }
});
test("invalid artifact and outside-domain requests refused",async()=>{
  const altered=Uint8Array.from(bytes);altered[altered.length-1]^=1;
  await assert.rejects(loadBloodTileShadow(altered),/digest/);
  await assert.rejects(loadBloodTileShadow(bytes.subarray(1)),/size/);
  for(const a of [[0,0,-1],[0,0,33],[NaN,0,3],[1000001,0,3],[0,0,1.5]])assert.throws(()=>reviewTileNeighborhood(...a),RangeError);
});
