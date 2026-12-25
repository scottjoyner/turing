import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {digest,encode} from '../depth-ingest/format.mjs';
// Public test-only key material.
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const journalKey=await key(41),authorityKey=await key(42);
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
export const config=root=>({journal:{dir:join(root,'journal'),key:journalKey,stream:'chunk-r41-test',moduleBytes,moduleHash,maxChunks:64},authority:{dir:join(root,'authority'),key:authorityKey,stream:'authority-r41-test'}});
export const frame=(seq,x=0)=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1,1,1,1]});
