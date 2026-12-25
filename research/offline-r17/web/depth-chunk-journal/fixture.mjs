import {readFile} from 'node:fs/promises';
import {encode,digest} from '../depth-ingest/format.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(39),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const args=dir=>({dir,key,stream:'chunk-r39-test',moduleBytes,moduleHash});
export const frame=(seq,x=0,over={})=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1,1,1,1],...over});
