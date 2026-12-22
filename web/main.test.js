import test from "node:test";
import assert from "node:assert/strict";
import {activeTileKeys,tileKey} from "./world.js";
test("tile keys are stable",()=>assert.equal(tileKey(-2,7),"-2:7"));
test("active neighborhood is deterministic and bounded",()=>{const a=activeTileKeys(0,0,2);assert.deepEqual(a,activeTileKeys(0,0,2));assert.equal(a.length,25);assert.equal(new Set(a).size,25);});
test("distant neighborhoods do not overlap",()=>{const a=new Set(activeTileKeys(0,0,1)),b=new Set(activeTileKeys(8,-3,1));assert.equal([...a].filter(k=>b.has(k)).length,0);});
