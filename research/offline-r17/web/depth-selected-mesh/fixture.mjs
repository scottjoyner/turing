import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {openSelectionAuthority} from '../depth-temporal-selection/authority.mjs';
import {openEvidenceFusion} from '../depth-temporal-evidence/evidence.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=async n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const jk=await key(155),ck=await key(156),enc=new TextEncoder(),ser=v=>enc.encode(JSON.stringify(v));
const pts=[[-1,-1,1],[-1,-1,3],[-1,1,1],[-1,1,3],[1,-1,1],[1,-1,3],[1,1,1],[1,1,3]];
const config=root=>({control:{dir:join(root,'a'),key:ck,stream:'r55d2b-control'},evidenceDir:join(root,'e'),dir:join(root,'c'),journal:{dir:join(root,'j'),key:jk,stream:'r55d2b-test',moduleBytes,moduleHash}});
async function input(h,seed=5510){
 const next=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};
 const left=Uint8Array.from({length:4096},next),right=Uint8Array.from({length:4096},next);for(let y=0;y<64;y++)for(let x=0;x<60;x++)right[y*64+x]=left[y*64+x+4];
 const manifest=ser({version:'turing/synthetic-temporal-input/v1',sourceClass:'synthetic-rectified',sequence:h.seq+1,parent:h,leftDigest:await digest(left),rightDigest:await digest(right),intrinsics:{fx:64,fy:64,cx:31.5,cy:31.5},baseline:.125,cell:.125,camera:pts,world:pts});
 return {left,right,manifest,manifestDigest:await digest(manifest)};
}
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r55d2b-'));try{const c=config(root);for(const d of [c.control.dir,c.evidenceDir,c.dir,c.journal.dir])await mkdir(d,{mode:0o700});await fn(c,root);}finally{await rm(root,{recursive:true,force:true});}}
const op=(c,h=genesis(),initialize=false)=>openSelectionAuthority({...c,minimumSelection:h,initialize});
export {config,input,dirs,op,key,genesis,moduleBytes,moduleHash};
