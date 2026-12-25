import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile,writeFile} from 'node:fs/promises';
import {digest} from '../tokenizer/tokenizer.mjs';
import {createWorld,manifest} from './world.mjs';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
const read=async p=>new Uint8Array(await readFile(new URL('../'+p,import.meta.url)));
const known=JSON.parse(await readFile(new URL('../learned-wide/qualification.json',import.meta.url),'utf8'));
const textArgs={manifestBytes:await read('learned-wide/manifest.json'),manifestHash:known.text.manifestHash,tokenizerBytes:await read('tokenizer/tokenizer.wasm'),vocabularyBytes:await read('learned-wide/vocabulary.bin'),modelBytes:await read('learned-wide/model.wasm'),checkpointBytes:await read('learned-wide/checkpoint.bin')};
const modules={graph:await read('graph/graph.wasm'),fusion:await read('poc013/fusion.wasm'),affine:await read('affine/affine.wasm'),renderer:await read('poc012/engine.wasm')};
const hashes=Object.fromEntries(await Promise.all(Object.entries(modules).map(async ([k,v])=>[k,await digest(v)])));
const manifestBytes=manifest(textArgs.manifestHash,hashes),manifestHash=await digest(manifestBytes),args={manifestBytes,manifestHash,textArgs,modules};
const symbols='ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',enc=new TextEncoder();
const expected=t=>[t%8+Math.floor(t/8)-5,2*Math.floor(t/8)-3,2+t%3];
const directions=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
function oracle(tokens){
 const positions=tokens.map(expected),voxels=positions.map(p=>[...p.map(v=>v+16),1]);const occupied=new Set(voxels.map(v=>v.slice(0,3).join(','))),faces=[];
 for(const [x,y,z] of voxels)for(const [d,[dx,dy,dz]] of directions.entries())if(!occupied.has([x+dx,y+dy,z+dz].join(',')))faces.push([x,y,z,d].join(','));
 return {positions,voxels,faces:faces.sort()};
}
test('held-out trained inference drives actual graph, voxel mesh and raster output',async()=>{
 const world=await createWorld(args),key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);let head=genesis(),records=[],count=0,pixels=0,faces=0;const frames=new Set(),reports=[];
 const held=[];for(let a=0;a<32;a++)for(let b=a+1;b<32;b++)for(let c=b+1;c<32;c++)if((a*31+b*17+c*13)%10===1)held.push([a,b,c]);
 for(let i=0;i<32;i++){
  const p=held[Math.floor(i*held.length/32)],prompt=p.map(t=>symbols[t]).join(''),out=await world.execute(prompt),o=oracle(p);
  assert.deepEqual(out.input,p);assert.deepEqual(out.tokens,p);assert.deepEqual(out.positions,o.positions);assert.deepEqual(out.voxels,o.voxels);assert.deepEqual(out.surface.map(v=>v.join(',')).sort(),o.faces);
  assert.equal(out.receipt.geometry.faces,o.faces.length);assert.equal(out.receipt.geometry.triangles,o.faces.length*2);assert.equal(await digest(out.frame),out.receipt.frameHash);assert.equal(out.frame.length,65536);assert.deepEqual(await world.execute(prompt),out);
  const record=await seal(key,'world',head,enc.encode(JSON.stringify(out.receipt)));records.push(record);head={seq:record.seq,tag:record.tag};frames.add(out.receipt.frameHash);count++;pixels+=out.receipt.geometry.pixelWrites;faces+=o.faces.length;reports.push({prompt,...out.receipt});
 }
 assert.equal(frames.size,32);await verifyChain(key,'world',records,head);await assert.rejects(verifyChain(key,'world',records.slice(0,-1),head),/length/);
 const tampered=structuredClone(records);tampered[0].payload='00'+tampered[0].payload.slice(2);await assert.rejects(verifyChain(key,'world',tampered,head),/authentication/);
 const report={status:'PASS',manifestHash,hashes,trajectories:count,generatedTokens:count*3,graphValues:count*9,voxels:count*3,faces,pixelWrites:pixels,uniqueFrames:frames.size,journalRecords:records.length,rollback:'rejected',tamper:'rejected',reports};
 await writeFile(new URL('./qualification.json',import.meta.url),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,reports:undefined}));
});
test('counterfactual prompt changes geometry; replay and simultaneous requests isolated',async()=>{
 const w=await createWorld(args),a=await w.execute('AFK'),b=await w.execute('BFK');assert.notEqual(a.receipt.graphHash,b.receipt.graphHash);assert.notEqual(a.receipt.frameHash,b.receipt.frameHash);
 const results=await Promise.all([w.execute('AFK'),w.execute('BFK')]);assert.deepEqual(results,[a,b]);results[0].frame.fill(0);results[0].tokens[0]=-1;assert.deepEqual(await w.execute('AFK'),a);
 for(const p of ['AAK','AF','AFKL','A?K','A'.repeat(13)])await assert.rejects(w.execute(p),/prompt budget|distinct|unknown/);
 assert.deepEqual(await w.execute('BFK'),b);
});
test('trusted manifest, module ABI and caller mutation checks',async()=>{
 const bad=modules.graph.slice();bad[0]^=1;await assert.rejects(createWorld({...args,modules:{...modules,graph:bad}}),/module digest/);
 const wrong=manifest('0'.repeat(64),hashes);await assert.rejects(createWorld({...args,manifestBytes:wrong,manifestHash:await digest(wrong)}),/text manifest binding/);
 const empty=Uint8Array.of(0,97,115,109,1,0,0,0),abi=manifest(textArgs.manifestHash,{...hashes,graph:await digest(empty)});await assert.rejects(createWorld({...args,manifestBytes:abi,manifestHash:await digest(abi),modules:{...modules,graph:empty}}),/world ABI/);
 const noncanonical=new Uint8Array([...manifestBytes,32]);await assert.rejects(createWorld({...args,manifestBytes:noncanonical,manifestHash:await digest(noncanonical)}),/canonical/);
 await assert.rejects(createWorld({...args,manifestHash:'0'.repeat(64)}),/world manifest digest/);
 const mutable=modules.graph.slice(),pending=createWorld({...args,modules:{...modules,graph:mutable}});mutable.fill(0);assert.deepEqual(await (await pending).execute('AFK'),await (await createWorld(args)).execute('AFK'));
});

test('independent output admission rejects corrupt bytes, inconsistent geometry and wrong pin',async()=>{
 const {verifyOutput}=await import('./audit.mjs'),world=await createWorld(args),a=await world.execute('AFK');assert.deepEqual(await verifyOutput(a,manifestHash),a.receipt);
 const mutations=[v=>v.frame[0]^=1,v=>v.positions[0][0]++,v=>v.voxels[0][3]=2,v=>v.surface[0][3]=7,v=>v.tokens[0]=32,v=>v.receipt.geometry.pixelWrites=0,v=>v.receipt.frameHash='0'.repeat(64),v=>v.receipt.extra='unexpected',v=>v.input.push(4)];
 for(const mutate of mutations){const v=structuredClone(a);mutate(v);await assert.rejects(verifyOutput(v,manifestHash));}
 await assert.rejects(verifyOutput(a,'0'.repeat(64)),/receipt pin/);
 const mutable=structuredClone(a),pending=verifyOutput(mutable,manifestHash);mutable.frame.fill(0);mutable.positions[0][0]=99;assert.deepEqual(await pending,a.receipt);
});
test('bounded audit CAS, duplicate refusal, capacity, tamper and trusted-head recovery checks',async()=>{
 const {createAudit}=await import('./audit.mjs'),world=await createWorld(args),a=await world.execute('AFK'),b=await world.execute('BFK'),c=await world.execute('CFK');
 const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']),ledger=createAudit({key,pin:manifestHash,stream:'r29',limit:2});
 const p=ledger.append(a,genesis());await assert.rejects(ledger.append(b,genesis()),/busy/);const first=await p;assert.equal(first.duplicate,false);
 await assert.rejects(ledger.append(b,genesis()),/stale head/);assert.deepEqual(await ledger.append(a,first.head),{duplicate:true,head:first.head});
 const corrupt=structuredClone(b);corrupt.frame[0]^=1;await assert.rejects(ledger.append(corrupt,first.head),/receipt digest/);assert.deepEqual(ledger.snapshot().head,first.head);
 const second=await ledger.append(b,first.head);assert.equal(second.head.seq,2);await assert.rejects(ledger.append(c,second.head),/capacity/);
 const saved=ledger.snapshot();await verifyChain(key,'r29',saved.records,saved.head);await assert.rejects(verifyChain(key,'r29',saved.records.slice(0,1),saved.head),/length/);saved.records[0].payload='00'+saved.records[0].payload.slice(2);await assert.rejects(verifyChain(key,'r29',saved.records,saved.head),/authentication/);
 assert.equal(ledger.snapshot().records.length,2);await verifyChain(key,'r29',ledger.snapshot().records,second.head);console.log(JSON.stringify({audit:'PASS',admitted:2,duplicateSuppressed:1,capacity:2,staleRejected:true,tamperRejected:true}));
});
