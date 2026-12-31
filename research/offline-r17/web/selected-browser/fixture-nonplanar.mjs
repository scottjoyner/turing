import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {openSelectionAuthority} from '../depth-temporal-selection/authority.mjs';
import {publishLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const bin=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(bin);
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [jk,ck,mk]=await Promise.all([key(155),key(156),key(157)]);
const enc=new TextEncoder(),ser=v=>enc.encode(JSON.stringify(v));
const pts=[[-1,-1,1],[-1,-1,3],[-1,1,1],[-1,1,3],[1,-1,1],[1,-1,3],[1,1,1],[1,1,3]];
async function input(h,seed,shift){
 const next=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};
 const left=Uint8Array.from({length:4096},next),right=Uint8Array.from({length:4096},next);for(let y=0;y<64;y++){const d=y<32?4:8;for(let x=0;x<64-d;x++)right[y*64+x]=left[y*64+x+d];}
 const manifest=ser({version:'turing/synthetic-temporal-input/v1',sourceClass:'synthetic-rectified',sequence:h.seq+1,parent:h,leftDigest:await digest(left),rightDigest:await digest(right),intrinsics:{fx:64,fy:64,cx:31.5,cy:31.5},baseline:.125,cell:.125,camera:pts,world:pts.map(p=>p.map((v,k)=>v+shift[k]))});
 return {left,right,manifest,manifestDigest:await digest(manifest)};
}
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r55d3-'));try{
 const c={control:{dir:join(root,'a'),key:ck,stream:'r55d3-control'},evidenceDir:join(root,'e'),dir:join(root,'c'),journal:{dir:join(root,'j'),key:jk,stream:'r55d3-frame',moduleBytes:bin,moduleHash}};
 const m={dir:join(root,'m'),key:mk,stream:'r55d3-catalog'},m2={...m,dir:join(root,'m2')};
 for(const d of [c.control.dir,c.evidenceDir,c.dir,c.journal.dir,m.dir,m2.dir])await mkdir(d,{mode:0o700});await fn(c,m,m2);
}finally{await rm(root,{recursive:true,force:true});}}
const op=(c,h=genesis(),initialize=false)=>openSelectionAuthority({...c,minimumSelection:h,initialize});
const bounds={min:[-16,-16,8],max:[16,16,24]};
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
function oracle(points,b){
 const out=[],dirs=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
 for(const k of points){const p=k.split(',').map(Number);if(p.some((v,i)=>v<b.min[i]||v>=b.max[i]))continue;for(let d=0;d<6;d++)if(!points.has(p.map((v,i)=>v+dirs[d][i]).join(',')))out.push([...p,d]);}return out.sort(order);
}
export {dirs,op,input,oracle,bounds,genesis,parse};
