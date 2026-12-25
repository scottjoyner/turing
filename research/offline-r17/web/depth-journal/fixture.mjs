import {readFile} from 'node:fs/promises';
import {digest,encode} from '../depth-ingest/format.mjs';
// Public deterministic test key only. Never use for actual authentication.
export const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(7),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const moduleBytes=new Uint8Array(await readFile(new URL('../poc013/fusion.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
export const frame=(seq,x=0)=>encode({seq,width:2,height:2,fx:2,fy:2,cx:.5,cy:.5,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[2,2,2,2]});
export const args=dir=>({dir,key,stream:'depth-test',moduleBytes,moduleHash});
