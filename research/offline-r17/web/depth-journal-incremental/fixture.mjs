import {readFile} from 'node:fs/promises';
import {digest,encode} from '../depth-ingest/format.mjs';
// Public deterministic test key only.
export const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(35),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const moduleBytes=new Uint8Array(await readFile(new URL('../depth-incremental/fusion.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
export const frame=(seq,x=0,wide=false)=>encode({seq,width:wide?64:2,height:wide?64:2,fx:wide?4096:2,fy:wide?4096:2,cx:wide?0:.5,cy:wide?0:.5,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:new Array(wide?4096:4).fill(wide?1:2)});
export const args=dir=>({dir,key,stream:'depth-r35-test',moduleBytes,moduleHash});
