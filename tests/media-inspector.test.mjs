import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixtures} from '../web/media-intent-fixtures.mjs';

// Minimal DOM/canvas doubles: exercise actual module state, not browser layout.
class Element {
  constructor() { this.children=[]; this.textContent=''; this.value='0'; this.disabled=true; }
  replaceChildren(){this.children=[];}
  append(...nodes){this.children.push(...nodes);}
  addEventListener(event,fn){this[event]=fn;}
}
const wait = ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await wait(5);}throw Error('state timeout');}
const fields = d=>Object.fromEntries(d.children.filter((_,i)=>i%2===0).map((e,i)=>[e.textContent,d.children[2*i+1].textContent]));
async function setup(id){
  const select=new Element(),status=new Element(),details=new Element(),rects=[];
  const ctx={clearRect(){rects.length=0;},fillRect(...a){rects.push(a);},strokeRect(){},fillText(){}};
  const canvas={width:360,height:260,getContext:()=>ctx};
  const nodes={'#fixture':select,'#status':status,'#details':details,'#frame':canvas};
  globalThis.document={querySelector:k=>nodes[k],createElement:()=>new Element()};
  await import(`../web/media-inspector.mjs?test=${id}`);
  await until(()=>status.textContent==='Verified fixture · inspection only');
  return {select,status,details,rects};
}

test('portrait and landscape metadata, geometry and HOLD',async()=>{
  const {select,status,details,rects}=await setup(1);
  const a=fields(details);assert.equal(a.Resolution,'1080 × 1920');assert.equal(a['Job SHA-256'],fixtures[0].job);
  assert.ok(rects[0][2]<rects[0][3]);assert.equal(a.Publication,'HOLD');
  select.value='1';await select.change();assert.equal(status.textContent,'Verified fixture · inspection only');
  const b=fields(details);assert.equal(b.Resolution,'1920 × 1080');assert.ok(rects[0][2]>rects[0][3]);
  assert.equal(b['Frame count'],'15');assert.equal(b.Duration,'15/30 s');assert.equal(b['Job SHA-256'],fixtures[1].job);
  assert.deepEqual([b.Publication,b.Privacy,b.Rights,b['Human approved']],['HOLD','PENDING','UNVERIFIED','false']);
});
test('invalid selection and failed digest clear prior state',async()=>{
  const {select,status,details,rects}=await setup(2);
  select.value='99';await select.change();assert.equal(status.textContent,'Refused · no verified request');
  assert.deepEqual(fields(details),{});assert.equal(rects.length,0);
  select.value='0';await select.change();assert.equal(status.textContent,'Verified fixture · inspection only');
  const original=crypto.subtle.digest;try{
    crypto.subtle.digest=async()=>new ArrayBuffer(32);select.value='1';await select.change();
    assert.equal(status.textContent,'Refused · no verified request');assert.deepEqual(fields(details),{});assert.equal(rects.length,0);
  }finally{crypto.subtle.digest=original;}
});
test('out-of-order completion cannot replace latest selection',async()=>{
  const {select,status,details}=await setup(3);const original=crypto.subtle.digest;let count=0;
  try{
    crypto.subtle.digest=async function(...args){if(++count===1)await wait(80);return original.apply(this,args);};
    select.value='1';const slow=select.change();select.value='0';const fast=select.change();await Promise.all([slow,fast]);
    assert.equal(status.textContent,'Verified fixture · inspection only');assert.equal(fields(details)['Job SHA-256'],fixtures[0].job);
  }finally{crypto.subtle.digest=original;}
});
test('home links to inspector; fixture count bounded',async()=>{
  const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');
  assert.match(html,/href="\.\/media-inspector\.html"/);assert.equal(fixtures.length,2);
});
