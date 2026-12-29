import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareFrame} from '../depth-temporal-fusion/fusion.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(155),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const text=new TextEncoder(),serialize=v=>text.encode(JSON.stringify(v));
const pts=[[-1,-1,1],[-1,-1,3],[-1,1,1],[-1,1,3],[1,-1,1],[1,-1,3],[1,1,1],[1,1,3]];
function rng(seed){return ()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};}
export async function input(h,{flat=false,shift=[0,0,0],d=4,seed=5510}={}){
 const next=rng(seed),left=Uint8Array.from({length:4096},()=>flat?80:next()),right=Uint8Array.from({length:4096},()=>flat?80:next());
 for(let y=0;y<64;y++)for(let x=0;x<64-d;x++)right[y*64+x]=left[y*64+x+d];
 const m={version:'turing/synthetic-temporal-input/v1',sourceClass:'synthetic-rectified',sequence:h.seq+1,parent:{...h},leftDigest:await digest(left),rightDigest:await digest(right),intrinsics:{fx:64,fy:64,cx:31.5,cy:31.5},baseline:.125,cell:.125,camera:pts.map(p=>p.slice()),world:pts.map(p=>p.map((v,i)=>v+shift[i]))};
 const manifest=serialize(m);return {left,right,manifest,manifestDigest:await digest(manifest)};
}
export {moduleBytes,moduleHash,key,prepareFrame,genesis};
