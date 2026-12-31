import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {prepareSpatialGraphCatalog,stagePartitions,selectResident} from '../../../web/spatial-partitions.js';
import {createSpatialRuntime} from '../../../web/spatial-runtime.js';
import {createBloodShadow} from '../../../web/blood-residency-shadow.js';
import {createRetention} from '../029/encoded-retention.mjs';
import {render as reference,initial,move} from '../../offline-r17/web/selected-navigation/perspective-reference.mjs';
assert(process.env.TURING_002E_ROOT,'TURING_002E_ROOT required');
const root=resolve(process.env.TURING_002E_ROOT),dir=join(root,'fixture'),native=process.env.TURING_002E_NATIVE,run=promisify(execFile);
const sha=b=>createHash('sha256').update(b).digest('hex'),read=n=>readFile(join(dir,n)),write=(n,v)=>writeFile(join(dir,n),v,{flag:'wx'});
const m=JSON.parse(await read('manifest.json')),catalog=m.id,source=(await read('source.sha256')).toString().trim();
const graph=await prepareSpatialGraphCatalog(m,catalog,source);
assert.equal(m.partitions.length,32);assert.deepEqual(Buffer.from(graph.bytes),await read('manifest.json'));
const kernel='8ae319454be4c921a4b526b6ecbf250b03140852cf7ab592fb0b9a170f725397',wasm=new Uint8Array(await readFile(join(root,'bitmask.wasm')));
assert.equal(sha(wasm),kernel);
const actions=Array.from({length:38},(_,i)=>['forward','forward','right','right','turn-left','left','back','back','turn-right','reset','left','left','forward','right','back','reset','right','forward','left'][i%19]);
const policies=[1,2,4,8].map(maxPartitions=>({maxPartitions,maxBytes:1500000}));
const reader=async(id,n)=>{assert(m.partitions.some(x=>x.id===id));const b=await read(id+'.bin');assert.equal(b.length,n);return b};
function hashFrame(f){return {pixels:sha(f.pixels),depth:sha(new Uint8Array(f.depth.buffer)),faces:sha(new Uint8Array(f.faces.buffer)),visits:f.visits,clipped:f.clipped}}
function snapshot(r){const state=structuredClone(r.state);delete state.partitions.transportReadBytes;return {state,...hashFrame(r.frame)}}
function independentIds(c,p){
 const ranked=m.partitions.map(e=>{const [x,,z]=e.pin.bounds.min,[X,,Z]=e.pin.bounds.max;const dx=c.x<x?x-c.x:c.x>X?c.x-X:0,dz=c.z<z?z-c.z:c.z>Z?c.z-Z:0;return [dx*dx+dz*dz,e.id,e.bytes]});
 ranked.sort((a,b)=>a[0]-b[0]||(a[1]<b[1]?-1:1));const ids=[];let bytes=0;
 for(const [,id,n] of ranked){if(ids.length===p.maxPartitions||bytes+n>p.maxBytes)break;ids.push(id);bytes+=n}return ids.sort();
}
if(process.argv[2]==='init'){
 assert(native);
 const invoke=async(bin,args)=>(await run(join(native,bin),args,{timeout:10000,maxBuffer:131072})).stdout;
 const db=join(dir,'spatial.sgj'),a0=join(dir,'anchor0.json'),a1=join(dir,'anchor1.json');
 await invoke('sensorgraft',['journal-init',db,'turing_spatial','turing_spatial_v1','1']);
 await write('anchor0.json',await invoke('sensorgraft',['journal-anchor',db]));
 const pub=JSON.parse(await invoke('sg_turing_spatial',['publish',db,a0,join(dir,'manifest.json'),catalog,source]));
 await write('publication.json',JSON.stringify(pub));await write('anchor1.json',JSON.stringify(pub.native_anchor));
 const nativeRaw=await invoke('sg_turing_spatial',['retrieve',db,a1,catalog,source]);assert.equal(nativeRaw,Buffer.from(graph.bytes).toString());await write('retrieved.json',nativeRaw);
 const binding={catalog,source,anchorDigest:sha(JSON.stringify(pub.native_anchor)),revision:sha(JSON.stringify({catalog,source,anchor:pub.native_anchor})),kernel},frames=[];
 for(const policy of policies){
  const rt=createSpatialRuntime();let c=initial(),previous;const list=[];
  for(let i=0;i<=actions.length;i++){
   if(i)c=move(c,actions[i-1]);const ids=independentIds(c,policy);assert.deepEqual(selectResident(m,c,policy),ids);
   previous=await stagePartitions(m,ids,reader,previous,catalog);
   const r=i?await rt.navigateStreamed(actions[i-1]):await rt.openStream(m,reader,policy,catalog);
   const x=snapshot(r),ref=hashFrame(reference(previous.mesh,c));for(const k of Object.keys(ref))assert.equal(x[k],ref[k]);
   assert.deepEqual(x.state.partitions.resident,ids);list.push(x);
  }frames.push(list);
 }
 await write('oracle.json',JSON.stringify({actions,policies,frames}));
 await write('fixture-config.json',JSON.stringify({binding,manifestFileHash:sha(nativeRaw),oracleHash:sha(await read('oracle.json'))}));
 console.log(JSON.stringify({status:'PASS',oracleFrames:156,sourceJournal:sha(await read('spatial.sgj'))}));process.exit(0);
}
const cfg=JSON.parse(await read('fixture-config.json')),oracle=JSON.parse(await read('oracle.json'));assert.equal(sha(await read('oracle.json')),cfg.oracleHash);
assert.equal(sha(await read('retrieved.json')),cfg.manifestFileHash);
const pi=Number(process.argv[2]),mode=process.argv[3],budget=Number(process.argv[4]);
assert([0,1,2,3].includes(pi)&&['baseline','encoded','decoded'].includes(mode)&&[0,15000,150000].includes(budget));
const policy=policies[pi],binding=cfg.binding;
let reads=0,bytes=0,logical=0,peakStage=0,peakCache=0,peakPartial=0,triangles=0,peakFrame=0,peakRetained=0;
const pressureBytes=Number(process.env.TURING_002E_PRESSURE??0);assert([0,16777216].includes(pressureBytes));const pressure=Buffer.alloc(pressureBytes,0x5a);
const memoryKeys=['rss','heapUsed','external','arrayBuffers'],sampleMax={},memoryStart=process.memoryUsage(),samples=[];
function sample(){const a=process.memoryUsage();for(const k of memoryKeys)sampleMax[k]=Math.max(sampleMax[k]??0,a[k]);}
const counted=async(id,n)=>{const b=await reader(id,n);reads++;bytes+=n;sample();return b};
const rt=createSpatialRuntime({shadowSelect:await createBloodShadow(wasm,kernel)});
const enc=mode==='encoded'?await createRetention(m,binding,budget,counted):null;
const load=enc?(id,n)=>enc.read(id,n,binding):counted,opt=mode==='decoded'?{binding,budget}:undefined;
function verify(r,i){
 assert.deepEqual(snapshot(r),oracle.frames[pi][i]);
 const p=r.state.partitions,cache=enc?.metrics().held??rt.retentionStatus()?.held??0,frame=r.frame.pixels.byteLength+r.frame.depth.byteLength+r.frame.faces.byteLength;
 logical+=p.reads;peakStage=Math.max(peakStage,p.stagingDecodedBytes);peakCache=Math.max(peakCache,cache);peakFrame=Math.max(peakFrame,frame);peakRetained=Math.max(peakRetained,p.retainedDecodedBytes);
 peakPartial=Math.max(peakPartial,p.stagingDecodedBytes+cache+frame);triangles=Math.max(triangles,r.state.triangles);sample();
 samples.push({i,stage:p.stagingDecodedBytes,retained:p.retainedDecodedBytes,cache,frame,profile:rt.frameProfile(),memory:process.memoryUsage()});
}
const t=performance.now();let r=await rt.openStream(m,load,policy,catalog,opt);const coldMs=performance.now()-t;verify(r,0);
let workMs=0;for(const [i,a] of actions.entries()){const t=performance.now();r=await rt.navigateStreamed(a);workMs+=performance.now()-t;verify(r,i+1)}
const evidence=await rt.shadowEvidence();assert.equal(evidence.payload.records.length,39);assert.equal(evidence.payload.dropped,0);assert(evidence.payload.records.every(x=>x.outcome==='committed'&&x.comparison==='match'));
const metrics=enc?.metrics()??rt.retentionStatus(),decodes=mode==='decoded'?metrics.decodes:logical+(mode==='encoded'?metrics.misses:0);
assert(peakCache<=budget);assert.equal(metrics?.reads??reads,reads);
assert(pressure.length===pressureBytes);const row={pressureBytes,policy:policy.maxPartitions,mode,budget,frames:39,coldMs,workMs,reads,bytes,logical,decodes,peakStage,peakCache,peakFrame,peakRetained,peakPartial,triangles,metrics,memoryStart,sampleMax,maxRssBytes:process.resourceUsage().maxRSS*1024,samples,evidence};
enc?.close();console.log(JSON.stringify(row));
