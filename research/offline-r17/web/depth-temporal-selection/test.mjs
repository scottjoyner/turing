import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fork} from 'node:child_process';
import {openSelectionAuthority} from './authority.mjs';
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
async function hashes(c){const out=[];for(const d of [c.control.dir,c.evidenceDir,c.dir,c.journal.dir])for(const n of (await readdir(d)).sort())out.push([d,n,await digest(await readFile(join(d,n)))]);return out;}
async function killAt(root,phase,id,token){
 const child=fork(new URL(import.meta.url),['child',root,phase,id??'',JSON.stringify(token)],{execArgv:[],stdio:['ignore','ignore','ignore','ipc']});
 await new Promise((resolve,reject)=>{let hit=false;const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('child timeout'));},10000);child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('message',m=>{if(m===phase){hit=true;child.kill('SIGKILL');}});child.on('exit',(code,signal)=>{clearTimeout(timer);if(hit&&signal==='SIGKILL')resolve();else reject(Error('child exited '+code));});});
}
if(process.argv[2]==='child'){
 const [,,,root,phase,id,t]=process.argv,c=config(root),h=JSON.parse(t),halt=async p=>{if(p===phase){process.send(p);await new Promise(()=>{});}};
 const s=await op({...c,phase:halt,journal:{...c.journal,phase:halt}},h);
 if(phase.startsWith('intent-'))await s.select(await input(genesis()),h,genesis());else await s.commit(id,h);
}else{
 test('three cold selected frames, exact same-frame alternate refused, authenticated monotonic completion',()=>dirs(async c=>{
  let h=genesis(),f=genesis();await op(c,h,true);
  for(let i=0;i<3;i++){
   const s=await op(c,h),p=await s.select(await input(f,5510+i),h,f),alternate=await (await openEvidenceFusion(c)).stage(await input(f,6610+i),f);
   assert.equal(p.frameDigest,alternate.frameDigest);assert.notEqual(p.objectDigest,alternate.objectDigest);
   const before=await hashes(c);await assert.rejects(s.commit(alternate.objectDigest,p.intent),/selected object/);await assert.rejects(s.recover(alternate.objectDigest,p.intent),/selected object/);await assert.rejects(s.select(await input(f),h,f),/stale/);assert.deepEqual(await hashes(c),before);
   const r=await (await op(c,p.intent)).commit(p.objectDigest,p.intent);h=r.completion;f=r.head;
   const a=await (await op(c,h)).inspect();assert.equal(a.completed.objectDigest,p.objectDigest);assert.deepEqual(a.frame,f);assert.equal(a.pending,null);
  }
  const r=await (await createJournal(c.journal)).recover(f);assert.equal(r.state.observations,7200);assert.equal(h.seq,6);
  const before=await hashes(c);await assert.rejects((await op(c,h)).commit('f'.repeat(64),genesis()),/stale/);assert.deepEqual(await hashes(c),before);
  console.log(JSON.stringify({frames:3,observations:r.state.observations,selectionRecords:6,sameFrameAlternatesRefused:3}));
 }));
 test('legacy frame, control corruption and trusted floor refusal',()=>dirs(async c=>{
  const h=genesis(),s=await op(c,h,true),p=await s.select(await input(h),h,h),r=await s.commit(p.objectDigest,p.intent);
  const file=join(c.control.dir,'selection-02.json'),raw=await readFile(file),bad=Buffer.from(raw);bad[bad.length-3]^=1;await writeFile(file,bad);await assert.rejects(op(c,r.completion));await writeFile(file,raw);
  await rm(file);await assert.rejects(op(c,r.completion),/trusted minimum/);await writeFile(file,raw);
  const before=await hashes(c);await assert.rejects(op({...c,control:{...c.control,dir:c.evidenceDir}},h),/distinct/);assert.deepEqual(await hashes(c),before);
 }));
 test('preexisting unselected journal is not retroactively certified',()=>dirs(async c=>{
  const h=genesis(),s=await openEvidenceFusion(c);await s.materialize(h);const p=await s.stage(await input(h),h);await s.commit(p.objectDigest,h);await assert.rejects(op(c,h,true),/journal length/);
 }));
 test('bounded inputs and cooperative lock exclusion',()=>dirs(async c=>{
  const h=genesis();await op(c,h,true);
  const i=await input(h),s=await op(c,h);
  await assert.rejects(s.select({...i,left:new Uint8Array(4097)},h,h),/byte budget/);
  await assert.rejects(s.select({...i,manifest:new Uint8Array(32769)},h,h),/byte budget/);
  let unblock,entered;const gate=new Promise(r=>unblock=r),ready=new Promise(r=>entered=r);
  const a=await op({...c,phase:async p=>{if(p==='intent-before-link'){entered();await gate;}}},h);
  const task=a.select(i,h,h);await ready;
  try{await assert.rejects(s.inspect(),/selection busy/);}finally{unblock();}
  const p=await task;assert.equal((await s.inspect()).pending.objectDigest,p.objectDigest);
 }));
 for(const phase of ['intent-before-link','intent-after-link','before-link','after-link','completion-after-link'])test('actual SIGKILL '+phase,()=>dirs(async(c,root)=>{
  const h=genesis();await op(c,h,true);let p;
  if(phase.startsWith('intent-'))await killAt(root,phase,null,h);
  else{p=await (await op(c,h)).select(await input(h),h,h);await killAt(root,phase,p.objectDigest,p.intent);}
  const s=await op(c,p?.intent??h),a=await s.inspect();
  if(a.completed){assert.equal(a.frame.seq,1);assert.equal(a.completed.objectDigest,p.objectDigest);}
  else{
   if(!a.pending)p=await s.select(await input(h),a.selection,h);
   else p={objectDigest:a.pending.objectDigest,intent:a.pending.intent};
   const r=await s.recover(p.objectDigest,p.intent);
   if(r.status==='STAGED_ONLY')await s.commit(p.objectDigest,p.intent);else assert.equal(r.status,'RECONCILED');
  }
  const after=await s.inspect();assert.equal(after.selection.seq,2);assert.equal(after.frame.seq,1);assert.equal((await readdir(c.journal.dir)).filter(n=>n.startsWith('frame-')).length,1);
 }));
}
