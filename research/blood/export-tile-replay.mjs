// Deterministic evidence export; no runtime execution or verdict-reuse authority.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {loadBloodTileShadow,reviewTileNeighborhood,BLOOD_TILE_SHA256} from "../../web/blood-tile-shadow.js";
const sha=s=>createHash("sha256").update(s).digest("hex");
const digestKeys=keys=>sha(keys.join("\n")+"\n");
const bytes=fs.readFileSync(new URL("../../web/fixtures/blood-tileprobe.wasm",import.meta.url));
const shadow=await loadBloodTileShadow(bytes);
const cases=[];
for(const x of [-1000000,-9,0,17,1000000])for(const z of [-1000000,-3,0,19,1000000])for(const r of [0,1,3,8,16,32]){
  const v=reviewTileNeighborhood(x,z,r,shadow);
  const candidate=[];
  for(let i=0;i<v.keys.length;i++)candidate.push(shadow.tile_x(x,r,i)+":"+shadow.tile_z(z,r,i));
  if(v.evidence.status!=="MATCH"||digestKeys(v.keys)!==digestKeys(candidate))throw Error("shadow mismatch");
  cases.push([x,z,r,v.keys.length,digestKeys(v.keys),digestKeys(candidate),"MATCH"]);
}
const receipt={artifact:BLOOD_TILE_SHA256,authority:"advisory_only",cases,execution_authorized:false,formal_proof:"NOT_RUN",schema:"turing.tile-replay.v1",verdict_reuse_authorized:false};
process.stdout.write(JSON.stringify(receipt));
