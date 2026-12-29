import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decodeMesh} from '../selected-browser/artifact.mjs';
import {initial,move,render} from './perspective.mjs';
import {verify,reference} from './oracle.mjs';
const p=process.argv[2]; // fixtures supplied via env for node --test
const dir=process.env.TURING_FIXTURE;
const mesh=await decodeMesh(new Uint8Array(await readFile(dir+'/world.bin')),JSON.parse(await readFile(dir+'/pin.json','utf8')));
test('admitted canonical artifact: independent ray/depth and nearest-face parity',()=>{
 let c=initial();for(const action of ['reset','right','forward','turn-right','left','back','turn-left']){
  c=move(c,action);const r=render(mesh,c),v=verify(mesh,c,r);assert.equal(v.checks,1024);assert.ok(v.covered>0);console.log(JSON.stringify({action,c,...v,visits:r.visits}));
 }
});
test('bounded navigation and geometry budget',()=>{
 let c=initial();for(let i=0;i<99;i++)c=move(c,'forward');assert.equal(c.z,4);assert.throws(()=>render(mesh,{...c,z:5}),/camera bounds/);assert.throws(()=>move(c,'unknown'),/action/);assert.throws(()=>render({...mesh,triangles:new Uint32Array(32768*6+3)},c),/budget/);
});
test('near clip and occlusion: two overlapping quads, near wins independent of ordering',()=>{
 const make=(zs)=>({vertices:Int16Array.from(zs.flatMap(z=>[-1,-1,z,1,-1,z,1,1,z,-1,1,z])),triangles:Uint32Array.of(0,1,2,0,2,3,4,5,6,4,6,7),faceRows:Int16Array.of(-1,-1,zs[0],5,-1,-1,zs[1],4)});
 // renderer-only fixture (not encoded TURMESH1 unit-face geometry).
 for(const zs of [[2,4],[4,2]]){const r=render(make(zs),initial());assert.equal(r.depth[64*128+64],.5);assert.equal(r.faces[64*128+64],zs[0]===2?0:1);}
 const r=render(make([0,4]),initial());assert.equal(r.clipped,2);assert.equal(r.depth[64*128+64],.25);
});
