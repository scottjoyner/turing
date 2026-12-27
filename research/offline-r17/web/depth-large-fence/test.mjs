import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,copyFile,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openFencedStore} from './fence.mjs';
import {createJournal} from '../depth-large-resume/journal.mjs';
import {encode,digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
const moduleBytes=new Uint8Array(await readFile(new URL('../depth-chunks/project.wasm',import.meta.url))),moduleHash=await digest(moduleBytes);
const key=n=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(n),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const [jk,ck]=await Promise.all([key(53),key(54)]);
const frame=seq=>encode({seq,width:4,height:1,fx:1,fy:1,cx:1.5,cy:0,cell:1,pose:[1,0,0,0,0,1,0,0,0,0,1,seq-1],depth:[1,1,1,1]});
const append=async(f,seq,h)=>{const b=frame(seq);return f.append(b,await digest(b),h);};
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r50b-'));try{for(const n of ['journal','checkpoint','control','next','nextcp'])await mkdir(join(root,n),{mode:0o700});const c={journal:{dir:join(root,'journal'),key:jk,stream:'r50b-journal',moduleBytes,moduleHash},checkpointDir:join(root,'checkpoint'),control:{dir:join(root,'control'),key:ck,stream:'r50b-control'},minimumHead:genesis(),minimumGeneration:genesis()};const dest={journalDir:join(root,'next'),checkpointDir:join(root,'nextcp')};await fn(c,dest);}finally{await rm(root,{recursive:true,force:true});}}
const start=c=>openFencedStore({...c,initialize:true});
const nextConfig=(c,d,h,g)=>({...c,journal:{...c.journal,dir:d.journalDir},checkpointDir:d.checkpointDir,minimumHead:h,minimumGeneration:g});
async function copy(c,d){for(const n of await readdir(c.journal.dir))if(/^frame-/.test(n))await copyFile(join(c.journal.dir,n),join(d.journalDir,n));}
async function hashes(dir){return Promise.all((await readdir(dir)).sort().map(async n=>[n,await digest(await readFile(join(dir,n)))]));}
test('real writable store handoff preserves source and retires old writers',()=>dirs(async(c,d)=>{
 const a=await start(c),g=a.generation(),one=await append(a,1,genesis()),b=await openFencedStore({...c,minimumHead:one.head,minimumGeneration:g});await copy(c,d);const before=await hashes(c.journal.dir),beforeCP=await hashes(c.checkpointDir),out=await a.handoff(d,one.head);assert.equal(out.generation.seq,2);assert.deepEqual(a.generation(),g);assert.deepEqual(a.minimumGeneration(),out.generation);await assert.rejects(b.recover(),/stale generation/);assert.deepEqual(b.minimumGeneration(),out.generation);await assert.rejects(append(a,2,one.head),/stale generation/);
 const n=await openFencedStore(nextConfig(c,d,one.head,out.generation));assert.deepEqual((await n.recover()).state,one.state);const two=await append(n,2,one.head);assert.equal(two.projectedSamples,4);assert.deepEqual((await (await createJournal({...c.journal,dir:d.journalDir})).recover(two.head)).state,two.state);assert.deepEqual(await hashes(c.journal.dir),before);assert.deepEqual(await hashes(c.checkpointDir),beforeCP);assert.equal((await n.view()).snapshot().observations,8);console.log(JSON.stringify({handoffs:1,retiredWriters:2,sourceUnchanged:true,successorProjectedSamples:4}));
}));
test('destination must contain exact admitted history; pending generation requires explicit reopen',()=>dirs(async(c,d)=>{
 let inject=false;const a=await start({...c,phase:async p=>{if(inject&&p==='after-link')throw Error('injected');}}),g=a.generation(),one=await append(a,1,genesis());await assert.rejects(a.handoff(d,one.head),/journal length/);assert.equal(a.minimumGeneration().seq,1);await copy(c,d);inject=true;await assert.rejects(a.handoff(d,one.head),/injected/);await assert.rejects(a.recover(),/stale generation/);const newer=a.minimumGeneration();assert.equal(newer.seq,2);await assert.rejects(openFencedStore(nextConfig(c,d,one.head,g)),/stale generation/);const n=await openFencedStore(nextConfig(c,d,one.head,newer));assert.deepEqual((await n.recover()).state,one.state);
}));
test('stale observed generation refuses restored old history',()=>dirs(async(c,d)=>{
 const a=await start(c),g=a.generation(),b=await openFencedStore({...c,minimumGeneration:g});const out=await a.handoff(d,genesis());await assert.rejects(b.recover(),/stale generation/);const p=join(c.control.dir,'generation-02.json'),raw=await readFile(p);await unlink(p);await assert.rejects(b.recover(),/generation below trusted minimum/);await assert.rejects(openFencedStore({...c,minimumGeneration:out.generation}),/generation below trusted minimum/);await writeFile(p,raw);assert.deepEqual((await (await openFencedStore(nextConfig(c,d,genesis(),out.generation))).recover()).head,genesis());
}));
test('journal successor adoption is explicit after interrupted frame publication',()=>dirs(async(c,d)=>{
 let inject=false;const a=await start({...c,journal:{...c.journal,phase:async p=>{if(inject&&p==='after-link')throw Error('injected');}}});inject=true;await assert.rejects(append(a,1,genesis()),/injected/);assert.deepEqual(a.minimumHead(),genesis());const p=await a.inspectPending();assert.equal(p.pending,true);await assert.rejects(a.adopt(genesis(),{...p.head,tag:'f'.repeat(64)}),/pending successor mismatch/);const one=await a.adopt(genesis(),p.head);assert.deepEqual(one.state,p.state);assert.deepEqual(a.minimumHead(),p.head);assert.deepEqual((await a.recover()).state,p.state);inject=false;assert.equal((await append(a,2,p.head)).state.observations,8);
}));
