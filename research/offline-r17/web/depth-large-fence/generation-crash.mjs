import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {openFencedStore} from './fence.mjs';
import {digest} from '../depth-ingest/format.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export async function config(root,id,h,g,phase){
 const [jk,ck]=await Promise.all([key(55),key(56)]);
 return {journal:{dir:join(root,'j'+id),key:jk,stream:'r50c-journal',moduleBytes,moduleHash},checkpointDir:join(root,'c'+id),control:{dir:join(root,'control'),key:ck,stream:'r50c-control'},minimumHead:h,minimumGeneration:g,phase};
}
if(process.send){
 const [root,h,g,stage]=process.argv.slice(2);
 const a=await openFencedStore(await config(root,0,JSON.parse(h),JSON.parse(g),async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}}));
 await a.handoff({journalDir:join(root,'j1'),checkpointDir:join(root,'c1')},JSON.parse(h));
 throw Error('missed crash boundary');
}
