import {mkdir,readdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {createJournal} from '../depth-chunk-cache/journal.mjs';
import {publishCatalog} from '../depth-world-catalog/catalog.mjs';
import {openCatalogSuccessorAuthority} from './authority.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [catalogKey,controlKey,...keys]=await Promise.all([101,102,103,104].map(key));
export const control=root=>({dir:join(root,'control'),key:controlKey,stream:'r51b-control'});
const ids=['left','right'];
export function catalog(root,label,expectedHead){
 return {dir:join(root,label+'-catalog'),key:catalogKey,stream:'r51b-catalog',expectedHead,locators:ids.map((id,i)=>({id,dir:join(root,label+'-'+id),key:keys[i]}))};
}
export const partition=(c,i)=>({...args(c.locators[i].dir),key:keys[i],stream:'r51b-'+ids[i]});
export const sample=(seq,x)=>frame(seq,x,{width:1,cx:0,depth:[1]});
export async function build(root,label,previous,frames){
 const c=catalog(root,label);await mkdir(c.dir,{mode:0o700});
 const partitions=[];
 for(const [i,l] of c.locators.entries()){
  await mkdir(l.dir,{mode:0o700});if(previous)for(const n of await readdir(previous.locators[i].dir))await copyFile(join(previous.locators[i].dir,n),join(l.dir,n));
  const conf=partition(c,i),j=await createJournal(conf);let h=previous?previous.partitions[i].head:genesis();
  for(const b of frames[i])h=(await j.append(b,await digest(b),h)).head;
  partitions.push({id:l.id,tile:[i,0,0],stream:conf.stream,moduleHash:conf.moduleHash,maxChunks:64,head:h});
 }
 c.partitions=partitions;c.cell=1;c.expectedHead=await publishCatalog(c);return c;
}
if(process.send){
 const [root,oldHead,newHead,g,stage]=process.argv.slice(2);
 const a=await openCatalogSuccessorAuthority({catalog:catalog(root,'old',JSON.parse(oldHead)),control:control(root),minimumGeneration:JSON.parse(g),phase:async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}}});
 await a.handoff(catalog(root,'new',JSON.parse(newHead)));throw Error('missed crash boundary');
}
