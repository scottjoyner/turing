import {mkdir,readdir,copyFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createStore} from '../depth-large-store/store.mjs';
import {publishLargeCatalog} from '../depth-large-catalog/catalog.mjs';
import {openLargeCatalogAuthority} from './authority.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [catalogKey,controlKey,...keys]=await Promise.all([121,122,123,124].map(key));
export const control=root=>({dir:join(root,'control'),key:controlKey,stream:'r51d-control'});
const ids=['left','right'];
export function catalog(root,label,expectedHead){return {dir:join(root,label+'-catalog'),key:catalogKey,stream:'r51d-catalog',expectedHead,locators:ids.map((id,i)=>({id,dir:join(root,label+'-'+id),checkpointDir:join(root,label+'-'+id+'-cp'),key:keys[i],moduleBytes:moduleBytes.slice()}))};}
export const partition=(c,i)=>({dir:c.locators[i].dir,key:keys[i],stream:'r51d-'+ids[i],moduleBytes,moduleHash,maxChunks:128});
export const plane=(seq,x=0)=>encode({seq,width:64,height:64,fx:1,fy:1,cx:32,cy:32,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,seq-2],depth:Array(4096).fill(1)});
export const sample=(seq,x)=>encode({seq,width:1,height:1,fx:1,fy:1,cx:0,cy:0,cell:1,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1]});
export async function build(root,label,previous,frames){
 const c=catalog(root,label);await mkdir(c.dir,{mode:0o700});const partitions=[];
 for(const [i,l] of c.locators.entries()){
  for(const dir of [l.dir,l.checkpointDir])await mkdir(dir,{mode:0o700});
  if(previous)for(const field of ['dir','checkpointDir'])for(const n of await readdir(previous.locators[i][field]))await copyFile(join(previous.locators[i][field],n),join(l[field],n));
  const conf=partition(c,i),s=await createStore({journal:conf,dir:l.checkpointDir});let h=previous?previous.partitions[i].head:genesis();if(!previous)await s.materialize(h);
  for(const b of frames[i])h=(await s.append(b,await digest(b),h)).head;
  partitions.push({id:l.id,tile:[i,0,0],stream:conf.stream,moduleHash,maxChunks:128,head:h});
 }
 c.partitions=partitions;c.cell=1;c.expectedHead=await publishLargeCatalog(c);return c;
}
if(process.send){
 const [root,oldHead,newHead,g,stage]=process.argv.slice(2);
 const a=await openLargeCatalogAuthority({catalog:catalog(root,'old',JSON.parse(oldHead)),control:control(root),minimumGeneration:JSON.parse(g),phase:async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}}});
 await a.handoff(catalog(root,'new',JSON.parse(newHead)));throw Error('missed crash boundary');
}
