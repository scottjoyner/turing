import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {openEvidenceFusion} from './evidence.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(155),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const enc=new TextEncoder(),ser=v=>enc.encode(JSON.stringify(v));
const pts=[[-1,-1,1],[-1,-1,3],[-1,1,1],[-1,1,3],[1,-1,1],[1,-1,3],[1,1,1],[1,1,3]];
async function config(root){return {evidenceDir:join(root,'e'),dir:join(root,'c'),journal:{dir:join(root,'j'),key,stream:'r55d2-test',moduleBytes,moduleHash}};}
async function input(h,seed=5510){
 const next=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)&255;};
 const left=Uint8Array.from({length:4096},next),right=Uint8Array.from({length:4096},next);for(let y=0;y<64;y++)for(let x=0;x<60;x++)right[y*64+x]=left[y*64+x+4];
 const manifest=ser({version:'turing/synthetic-temporal-input/v1',sourceClass:'synthetic-rectified',sequence:h.seq+1,parent:h,leftDigest:await digest(left),rightDigest:await digest(right),intrinsics:{fx:64,fy:64,cx:31.5,cy:31.5},baseline:.125,cell:.125,camera:pts,world:pts});
 return {left,right,manifest,manifestDigest:await digest(manifest)};
}
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r55d2-'));try{const c=await config(root);for(const d of [c.evidenceDir,c.dir,c.journal.dir])await mkdir(d,{mode:0o700});await fn(c,root);}finally{await rm(root,{recursive:true,force:true});}}
async function hashes(c){const out=[];for(const d of [c.evidenceDir,c.dir,c.journal.dir])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
async function killAt(root,phase,id){
 const child=fork(new URL(import.meta.url),['child',root,phase,id??''],{execArgv:[],stdio:['ignore','ignore','ignore','ipc']});
 const done=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('child timeout'));},10000);child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('message',m=>{if(m===phase)child.kill('SIGKILL');});child.on('exit',(code,signal)=>{clearTimeout(timer);if(signal==='SIGKILL')resolve();else reject(Error('child exited '+code));});});await done;
}
if(process.argv[2]==='child'){
 const [, , ,root,phase,id]=process.argv,c=await config(root),halt=async p=>{if(p===phase){process.send(p);await new Promise(()=>{});}};
 const s=await openEvidenceFusion({...c,phase:halt,journal:{...c.journal,phase:halt}});
 if(phase.startsWith('evidence-'))await s.stage(await input(genesis()),genesis());else await s.commit(id,genesis());
}else{
 test('durable source evidence reproduces frame and reconciles three exact committed prefixes',()=>dirs(async c=>{
  let h=genesis();await (await openEvidenceFusion(c)).materialize(h);
  for(let i=0;i<3;i++){const s=await openEvidenceFusion(c),p=await s.stage(await input(h,5510+i),h);assert.deepEqual(await s.stage(await input(h,5510+i),h),p);assert.equal((await s.recover(p.objectDigest,h)).status,'STAGED_ONLY');
   const r=await (await openEvidenceFusion(c)).commit(p.objectDigest,h),v=await (await openEvidenceFusion(c)).recover(p.objectDigest,h);assert.equal(v.status,'RECONCILED');assert.deepEqual(v.state,r.state);assert.equal(r.projectedSamples,4096);assert.equal(v.frameDigest,p.frameDigest);h=r.head;
  }
  const j=await createJournal(c.journal),r=await j.recover(h);assert.equal(r.state.observations,7200);assert.equal((await readdir(c.evidenceDir)).length,3);console.log(JSON.stringify({frames:3,observations:r.state.observations,objects:3,reconciled:3}));
 }));
 test('corrupt objects, unrelated pending frame, duplicate JSON and alias reject without adopting',()=>dirs(async c=>{
  const h=genesis(),s=await openEvidenceFusion(c);await s.materialize(h);const i=await input(h),p=await s.stage(i,h),q=await s.stage(await input(h,5511),h); // different rasters, same output possible
  const changed=JSON.parse(new TextDecoder().decode(i.manifest));changed.world=pts.map(v=>[v[0]+.25,v[1],v[2]]);const manifest=ser(changed),other=await s.stage({...i,manifest,manifestDigest:await digest(manifest)},h);
  assert.notEqual(other.frameDigest,p.frameDigest);const path=join(c.evidenceDir,'estimate-'+p.objectDigest+'.json'),old=await readFile(path),bad=Buffer.from(old);bad[3]^=1;await writeFile(path,bad);
  const before=await hashes(c);await assert.rejects(s.commit(p.objectDigest,h),/object digest/);assert.deepEqual(await hashes(c),before);await writeFile(path,old);
  const dup=enc.encode(new TextDecoder().decode(i.manifest).replace('{"version":','{"version":"duplicate","version":'));await assert.rejects(s.stage({...i,manifest:dup,manifestDigest:await digest(dup)},h),/noncanonical/);
  await assert.rejects(openEvidenceFusion({...c,evidenceDir:c.dir}),/distinct/);
  await s.commit(p.objectDigest,h);const after=await hashes(c);await assert.rejects(s.recover(other.objectDigest,h),/pending frame evidence mismatch/);assert.deepEqual(await hashes(c),after);
  assert.equal(q.frameDigest,p.frameDigest);assert.notEqual(q.objectDigest,p.objectDigest); // journal binds frame, not which source produced it
 }));
 for(const phase of ['evidence-before-link','evidence-after-sync','before-link','after-link','frame-acknowledged'])test('actual SIGKILL '+phase,()=>dirs(async(c,root)=>{
  const h=genesis(),s=await openEvidenceFusion(c);await s.materialize(h);
  let p;if(phase.startsWith('evidence-')){await killAt(root,phase);const names=(await readdir(c.evidenceDir)).filter(x=>x.startsWith('estimate-'));assert.equal(names.length,phase==='evidence-before-link'?0:1);p=await s.stage(await input(h),h);}else{p=await s.stage(await input(h),h);await killAt(root,phase,p.objectDigest);}
  const r=await (await openEvidenceFusion(c)).recover(p.objectDigest,h);
  if(phase.startsWith('evidence-')||phase==='before-link'){assert.equal(r.status,'STAGED_ONLY');assert.equal((await s.commit(p.objectDigest,h)).head.seq,1);}else{assert.equal(r.status,'RECONCILED');assert.equal(r.head.seq,1);}
  assert.equal((await readdir(c.journal.dir)).filter(n=>n.startsWith('frame-')).length,1);
 }));
}
