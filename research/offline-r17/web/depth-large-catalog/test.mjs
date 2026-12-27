import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openFencedStore} from '../depth-large-fence/fence.mjs';
import {publishCatalog,openCatalog} from './catalog.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const frame=(seq,x=0,cell=1)=>encode({seq,width:1,height:1,fx:1,fy:1,cx:0,cy:0,cell,pose:[1,0,0,x,0,1,0,0,0,0,1,0],depth:[1]});
const plane=(seq,z)=>encode({seq,width:64,height:64,fx:1,fy:1,cx:0,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,z-1],depth:Array(4096).fill(1)});
const add=async(f,b)=>f.append(b,await digest(b),f.minimumHead());
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r52-'));try{const cat=join(root,'catalog');await mkdir(cat,{mode:0o700});const locators=[],handles=[];for(let i=0;i<2;i++){const id='tile'+i,j=join(root,id+'-j'),c=join(root,id+'-c'),d=join(root,id+'-d');for(const p of [j,c,d])await mkdir(p,{mode:0o700});const l={id,journal:{dir:j,key:await key(60+i*2),stream:id+'-journal',moduleBytes,moduleHash},checkpointDir:d,control:{dir:c,key:await key(61+i*2),stream:id+'-control'}};locators.push(l);handles.push(await openFencedStore({...l,minimumHead:genesis(),minimumGeneration:genesis(),initialize:true}));}const config={dir:cat,key:await key(65),stream:'r52-catalog',cell:1,locators};const rows=()=>locators.map((l,i)=>({id:l.id,tile:[i,0,0],stream:l.journal.stream,controlStream:l.control.stream,moduleHash,maxChunks:128,head:handles[i].minimumHead(),generation:handles[i].generation()}));await fn({root,config,rows,handles,locators});}finally{await rm(root,{recursive:true,force:true});}}
test('exact fenced vector crosses tile seam and remains immutable after append',()=>dirs(async({config,rows,handles})=>{
 await add(handles[0],frame(1,127));await add(handles[1],frame(1,-128));const parts=rows(),h=await publishCatalog({...config,partitions:parts}),v=await openCatalog({...config,expectedHead:h}),q=v.query({min:[127,0,1],max:[129,1,2]});
 assert.deepEqual(q.voxels,[[127,0,1,1],[128,0,1,1]]);assert.equal(q.intersectingPartitions,2);assert.equal(q.scannedCounters,2);assert.equal(v.summarize().observations,2);assert.throws(()=>v.query({min:[127,0,1],max:[129,1,2],limit:1}),/capacity/);assert.throws(()=>v.query({min:[0,0,0],max:[0,1,1]}),/bounds/);
 const m=v.manifest();m.partitions[0].head.tag='f'.repeat(64);assert.deepEqual(v.manifest().partitions,parts);await add(handles[0],frame(2,127));assert.deepEqual(v.query({min:[127,0,1],max:[129,1,2]}),q);await assert.rejects(openCatalog({...config,expectedHead:h}),/journal length/);
}));
test('generation handoff requires new manifest; old exact snapshot is historical only',()=>dirs(async({root,config,rows,handles,locators})=>{
 await add(handles[0],frame(1,127));await add(handles[1],frame(1,-128));const h=await publishCatalog({...config,partitions:rows()}),v=await openCatalog({...config,expectedHead:h}),j=join(root,'next-j'),d=join(root,'next-d');await mkdir(j,{mode:0o700});await mkdir(d,{mode:0o700});for(const n of await readdir(locators[0].journal.dir))if(n.startsWith('frame-'))await copyFile(join(locators[0].journal.dir,n),join(j,n));
 const out=await handles[0].handoff({journalDir:j,checkpointDir:d},handles[0].minimumHead());assert.equal(out.generation.seq,2);await assert.rejects(openCatalog({...config,expectedHead:h}),/stale generation/);
 const next={...locators[0],journal:{...locators[0].journal,dir:j},checkpointDir:d};handles[0]=await openFencedStore({...next,minimumHead:out.head,minimumGeneration:out.generation});locators[0]=next;const dir=join(root,'catalog2');await mkdir(dir,{mode:0o700});const c2={...config,dir},h2=await publishCatalog({...c2,partitions:rows()}),v2=await openCatalog({...c2,expectedHead:h2});assert.equal(v2.summarize().observations,v.summarize().observations);assert.equal(v2.summarize().partitions[0].generation.seq,2);assert.notDeepEqual(h,h2);
}));
test('tampered catalog, duplicate tiles, wrong cell and storage aliases fail closed',()=>dirs(async({config,rows,handles,locators})=>{
 await add(handles[0],frame(1,0));await add(handles[1],frame(1,0,2));let parts=rows();await assert.rejects(publishCatalog({...config,partitions:parts}),/state mismatch/);await assert.rejects(publishCatalog({...config,partitions:[parts[0],{...parts[1],tile:parts[0].tile}]}),/duplicate/);assert.deepEqual(await readdir(config.dir),[]);
 // A separate catalog may intentionally bind a single partition with a common cell.
 parts=[parts[0]];const one={...config,locators:[locators[0]]},h=await publishCatalog({...one,partitions:parts});await assert.rejects(publishCatalog({...one,partitions:parts}),/EEXIST/);await assert.rejects(openCatalog({...one,expectedHead:{...h,tag:'f'.repeat(64)}}),/head|authentication/);
 const p=join(config.dir,'catalog.json'),raw=await readFile(p,'utf8'),bad=JSON.parse(raw);bad.manifest.partitions[0].tile=[2,0,0];await writeFile(p,JSON.stringify(bad));await assert.rejects(openCatalog({...one,expectedHead:h}),/binding/);await writeFile(p,raw);assert.equal((await openCatalog({...one,expectedHead:h})).summarize().occupied,1);
 await assert.rejects(openCatalog({...one,expectedHead:h,locators:[{...locators[0],checkpointDir:locators[0].journal.dir}]}),/distinct/);
}));
test('two full independent tiles exceed single-world frame and voxel bounds',()=>dirs(async({config,rows,handles})=>{
 for(const f of handles)for(let i=1;i<=16;i++)await add(f,plane(i,i-1));
 const h=await publishCatalog({...config,partitions:rows()}),v=await openCatalog({...config,expectedHead:h}),s=v.summarize();assert.deepEqual([s.frames,s.chunks,s.occupied,s.observations],[32,256,131072,131072]);
 const q=v.query({min:[256,0,0],max:[258,2,2]});assert.equal(q.intersectingPartitions,1);assert.equal(q.voxels.length,8);assert.equal(q.scannedCounters,8);
 console.log(JSON.stringify({frames:s.frames,chunks:s.chunks,occupied:s.occupied,observations:s.observations,queryCounters:q.scannedCounters}));
}));
test('R54 immutable catalog reduction crosses signed tile seam with a global read budget',()=>dirs(async({config,rows,handles})=>{
 await add(handles[0],frame(1,127));await add(handles[1],frame(1,-128));
 const h=await publishCatalog({...config,partitions:rows()}),v=await openCatalog({...config,expectedHead:h,reductionBudget:2018472});
 const bounds={min:[127,0,1],max:[129,1,2]},r=v.reduce({...bounds,maxReads:2});
 assert.equal(r.occupied,2);assert.equal(r.observations,2);assert.equal(r.metrics.rawCounterReads,2);assert.equal(r.metrics.prefixReads,0);
 assert.throws(()=>v.reduce({...bounds,maxReads:1}),/budget/);
 await assert.rejects(openCatalog({...config,expectedHead:h,reductionBudget:0}),/budget/);
 const ordinary=await openCatalog({...config,expectedHead:h});assert.equal(ordinary.reduce,undefined);
 await add(handles[0],frame(2,127));assert.deepEqual(v.reduce({...bounds,maxReads:2}),r);
 await assert.rejects(openCatalog({...config,expectedHead:h,reductionBudget:2018472}),/journal length/);
}));
test('R54 full two-tile aggregate matches independent fixture without materialized voxel rows',()=>dirs(async({config,rows,handles})=>{
 for(const f of handles)for(let i=1;i<=16;i++)await add(f,plane(i,i-1));
 const h=await publishCatalog({...config,partitions:rows()}),v=await openCatalog({...config,expectedHead:h,reductionBudget:2018472});
 const all=v.reduce({min:[-128,-128,-128],max:[384,128,128],maxReads:4096});
 assert.deepEqual([all.occupied,all.observations,all.metrics.prefixReads,all.metrics.rawCounterReads,all.metrics.materializedVoxelRows,all.metrics.cacheBytes,all.metrics.buildCounterReads],[131072,131072,4096,0,0,2018472,131072]);
 let seed=5401,checks=0,reads=0;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 for(let i=0;i<128;i++){const min=[rand(400)-32,rand(96)-16,rand(32)-8],max=min.map(x=>x+1+rand(32));const r=v.reduce({min,max});
  const extent=(k,a,b)=>Math.max(0,Math.min(max[k],b)-Math.max(min[k],a));
  const count=(extent(0,0,64)+extent(0,256,320))*extent(1,0,64)*extent(2,0,16);
  assert.equal(r.occupied,count);assert.equal(r.observations,count);reads+=r.metrics.prefixReads+r.metrics.rawCounterReads;checks++;
 }
 assert.throws(()=>v.reduce({min:[-128,-128,-128],max:[384,128,128],maxReads:4095}),/budget/);
 console.log(JSON.stringify({tiles:2,frames:32,occupied:all.occupied,prefixReads:all.metrics.prefixReads,rawReads:all.metrics.rawCounterReads,cacheBytes:all.metrics.cacheBytes,holdouts:checks,holdoutReads:reads}));
}));
test('R55 persisted catalog bridges historical and coherent current reductions without changing receipts',()=>dirs(async({config,rows,handles})=>{
 await add(handles[0],frame(1,127));await add(handles[1],frame(1,-128));
 const h=await publishCatalog({...config,partitions:rows()}),v=await openCatalog({...config,expectedHead:h,reductionBudget:2018472}),raw=await readFile(join(config.dir,'catalog.json'));
 const region={min:[127,0,1],max:[129,1,2],maxReads:2},historical=v.reduce(region),current=await v.reduceCurrent(region);
 assert.deepEqual(current.catalogHead,h);assert.notDeepEqual(current.vectorHead,h);
 assert.deepEqual([current.occupied,current.observations,current.reads,current.verifiedPartitions],[historical.occupied,historical.observations,2,2]);
 assert.deepEqual(current.receipts.map(x=>x.head),rows().map(x=>x.head));
 await assert.rejects(v.reduceCurrent({...region,maxReads:1}),/budget/);
 await add(handles[1],frame(2,-128));
 assert.deepEqual(v.reduce(region),historical);
 await assert.rejects(v.reduceCurrent({min:[127,0,1],max:[128,1,2]}),/journal length|stale/);
 assert.deepEqual(await readFile(join(config.dir,'catalog.json')),raw);
}));
test('R55 coherent catalog rejects a retired partition even outside the query and admits a fresh catalog',()=>dirs(async({root,config,rows,handles,locators})=>{
 await add(handles[0],frame(1,127));await add(handles[1],frame(1,-128));
 const h=await publishCatalog({...config,partitions:rows()}),v=await openCatalog({...config,expectedHead:h}),region={min:[127,0,1],max:[128,1,2],maxReads:1};
 const before=await v.reduceCurrent(region);assert.equal(before.observations,1);assert.equal(before.verifiedPartitions,2);
 const j=join(root,'r55-next-j'),d=join(root,'r55-next-d');await mkdir(j,{mode:0o700});await mkdir(d,{mode:0o700});
 for(const n of await readdir(locators[1].journal.dir))if(n.startsWith('frame-'))await copyFile(join(locators[1].journal.dir,n),join(j,n));
 const out=await handles[1].handoff({journalDir:j,checkpointDir:d},handles[1].minimumHead());
 await assert.rejects(v.reduceCurrent(region),/stale generation/);
 const next={...locators[1],journal:{...locators[1].journal,dir:j},checkpointDir:d};handles[1]=await openFencedStore({...next,minimumHead:out.head,minimumGeneration:out.generation});locators[1]=next;
 const dir=join(root,'r55-new-catalog');await mkdir(dir,{mode:0o700});const c={...config,dir},h2=await publishCatalog({...c,partitions:rows()}),v2=await openCatalog({...c,expectedHead:h2});
 const after=await v2.reduceCurrent(region);assert.equal(after.observations,1);assert.equal(after.receipts[1].generation.seq,2);assert.deepEqual(after.catalogHead,h2);assert.notDeepEqual(h2,h);
}));
