import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareFrame,openTemporalFusion} from './fusion.mjs';
import {digest,parse} from '../depth-ingest/format.mjs';
import {createJournal} from '../depth-large/journal.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(155),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const text=new TextEncoder(),serialize=v=>text.encode(JSON.stringify(v));
const pts=[[-1,-1,1],[-1,-1,3],[-1,1,1],[-1,1,3],[1,-1,1],[1,-1,3],[1,1,1],[1,1,3]];
function rng(seed){return ()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};}
async function input(h,{flat=false,shift=[0,0,0],d=4,seed=5510}={}){
 const next=rng(seed),left=Uint8Array.from({length:4096},()=>flat?80:next()),right=Uint8Array.from({length:4096},()=>flat?80:next());
 for(let y=0;y<64;y++)for(let x=0;x<64-d;x++)right[y*64+x]=left[y*64+x+d];
 const m={version:'turing/synthetic-temporal-input/v1',sourceClass:'synthetic-rectified',sequence:h.seq+1,parent:{...h},leftDigest:await digest(left),rightDigest:await digest(right),intrinsics:{fx:64,fy:64,cx:31.5,cy:31.5},baseline:.125,cell:.125,camera:pts.map(p=>p.slice()),world:pts.map(p=>p.map((v,i)=>v+shift[i]))};
 const manifest=serialize(m);return {left,right,manifest,manifestDigest:await digest(manifest)};
}
async function mutate(i,fn){const m=JSON.parse(new TextDecoder().decode(i.manifest));fn(m);const manifest=serialize(m);return {...i,manifest,manifestDigest:await digest(manifest)};}
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r55d-'));try{const dir=join(root,'cp'),jd=join(root,'journal');await mkdir(dir,{mode:0o700});await mkdir(jd,{mode:0o700});await fn({dir,journal:{dir:jd,key,stream:'r55d-synthetic',moduleBytes,moduleHash}},root);}finally{await rm(root,{recursive:true,force:true});}}
async function hashes(c){const out=[];for(const d of [c.dir,c.journal.dir])for(const n of (await readdir(d)).sort())out.push([n,await digest(await readFile(join(d,n)))]);return out;}
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
test('three cold estimated-depth and fitted-pose appends match independent analytic geometry and original full replay',()=>dirs(async c=>{
 let h=genesis(),visits=0,observations=0;const expected=new Map(),receipts=[];
 await (await openTemporalFusion(c)).materialize(h);
 const j=await createJournal(c.journal);
 for(const [k,shift] of [[0,0,0],[.25,0,.125],[0,-.25,.25]].entries()){
  const i=await input(h,{shift,seed:5510+k}),p=await prepareFrame(i,h),again=await prepareFrame(i,h);assert.deepEqual(again,p);
  const f=parse(p.frame);assert.equal(f.seq,k+1);assert.equal(p.evidence.acceptedDepth,2400);
  // Known fixture disparity and translation; analytic projection independent of fit.
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(f.depth[y*64+x]){
   assert.equal(f.depth[y*64+x],2);const q=[Math.floor((2*x-63)/8+shift[0]*8),Math.floor((2*y-63)/8+shift[1]*8),16+shift[2]*8],id=q.join(',');
   expected.set(id,(expected.get(id)||0)+1);observations++;
  }
  const s=await openTemporalFusion(c),r=await s.append(i,h);assert.equal(r.receipt.estimateDigest,p.evidenceDigest);assert.equal(r.receipt.frameDigest,p.frameDigest);assert.equal(r.receiptDigest,await digest(serialize(r.receipt)));
  receipts.push(r.receiptDigest);h=r.result.head;visits+=r.result.projectedSamples;
  const original=await j.exportCheckpoint(h);assert.deepEqual(r.result.state,original.state);
  const name='checkpoint-'+String(h.seq).padStart(2,'0')+'-'+h.tag+'.bin';
  assert.deepEqual(await readFile(join(c.dir,name)),Buffer.from(original.bytes));
  const view=await (await openTemporalFusion(c)).view(h);
  assert.deepEqual(view.snapshot(),original.state);assert.equal(view.metrics().projectedSamples,0);
  const rows=view.query({min:[-128,-128,-128],max:[128,128,128]}).voxels;
  assert.deepEqual(rows,[...expected].map(([k,n])=>[...k.split(',').map(Number),n]).sort(order));
 }
 assert.equal(new Set(receipts).size,3);assert.equal(visits,12288);assert.equal(observations,7200);
 console.log(JSON.stringify({frames:3,observations,occupied:expected.size,projectedSamples:visits,fullReplayCheckpointParity:3,receiptCount:3}));
}));
test('source, parent, coverage, pose and calibration failures preserve journal and checkpoint bytes',()=>dirs(async c=>{
 const s=await openTemporalFusion(c),h=genesis();await s.materialize(h);const i=await input(h),before=await hashes(c);
 const bad=i.left.slice();bad[0]^=1;await assert.rejects(s.append({...i,left:bad},h),/raster digest/);
 await assert.rejects(s.append({...i,manifestDigest:'f'.repeat(64)},h),/manifest digest/);
 for(const [fn,re] of [[m=>m.parent.tag='f'.repeat(64),/parent binding/],[m=>m.sourceClass='real',/source or parent/],[m=>m.world[0][0]+=1,/residual/],[m=>m.intrinsics.fx=64.0000001,/FP32/],[m=>m.camera=pts.map((_,k)=>[k,0,0]),/collinear/]])await assert.rejects(s.append(await mutate(i,fn),h),re);
 await assert.rejects(s.append(await input(h,{flat:true}),h),/coverage/);
 assert.deepEqual(await hashes(c),before);const good=await s.append(i,h);assert.equal(good.result.head.seq,1);
 const after=await hashes(c);await assert.rejects(s.append(i,h),/length/);assert.deepEqual(await hashes(c),after);
}));
test('copies caller-owned bytes and returns reproducible evidence without claiming durable sidecar',async()=>{
 const h=genesis(),i=await input(h),expected=await prepareFrame(i,h),p=prepareFrame(i,h);i.left.fill(0);i.right.fill(0);i.manifest.fill(0);h.tag='f'.repeat(64);assert.deepEqual(await p,expected);
 assert.equal(expected.evidence.status,'SYNTHETIC_ESTIMATE_SUPPLIED_CORRESPONDENCES');
});
