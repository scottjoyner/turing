// Experimental only: Blood output is never used as authoritative world state.
import {activeTileKeys} from "./world.js";
export const BLOOD_TILE_SHA256="48db634ec54915728f7779b0d973cd46cbc9b37ccb578aee7e028e0ceb0bbdd1";
const bounded=(x,z,r)=>[x,z,r].every(Number.isSafeInteger)&&Math.abs(x)<=1000000&&Math.abs(z)<=1000000&&r>=0&&r<=32;
export async function loadBloodTileShadow(bytes){
  const copy=new Uint8Array(bytes).slice();
  if(copy.length!==2772)throw new Error("Blood artifact size mismatch");
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",copy)),x=>x.toString(16).padStart(2,"0")).join("");
  if(hash!==BLOOD_TILE_SHA256)throw new Error("Blood artifact digest mismatch");
  const module=new WebAssembly.Module(copy);
  if(WebAssembly.Module.imports(module).length!==0)throw new Error("Blood artifact imports");
  const e=new WebAssembly.Instance(module,{}).exports;
  if(typeof e.tile_x!=="function"||typeof e.tile_z!=="function")throw new Error("Blood ABI");
  e.__wasm_call_ctors?.();
  return Object.freeze({tile_x:e.tile_x,tile_z:e.tile_z});
}
export function reviewTileNeighborhood(cx,cz,radius=3,shadow=null){
  if(!bounded(cx,cz,radius))throw new RangeError("outside bounded shadow scope");
  const keys=activeTileKeys(cx,cz,radius);
  let status="UNAVAILABLE";
  if(shadow){
    try{
      status="MATCH";
      for(let i=0;i<keys.length;i++){
        const x=shadow.tile_x(cx,radius,i),z=shadow.tile_z(cz,radius,i);
        if(!Number.isSafeInteger(x)||!Number.isSafeInteger(z)||keys[i]!==x+":"+z){status="MISMATCH";break;}
      }
    }catch{status="ERROR";}
  }
  return {keys,evidence:{schema:"turing.tile-shadow.v1",status,authority:"advisory_only",execution_authorized:false,verdict_reuse_authorized:false}};
}
