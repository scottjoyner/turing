import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDirectionalConfidence as create} from '../../../web/directional-confidence.js';
const s=(revision,x,yaw=0)=>({revision,camera:{x,y:0,z:0,yaw}});
test('two consecutive changing movements',()=>{const g=create();assert(!g.observe(s(1,0),'reset'));assert(!g.observe(s(2,1),'right'));assert(g.observe(s(3,2),'right'));assert(g.observe(s(4,3),'right'));assert.equal(g.metrics().accepted,2)});
test('reverse, reset and clamped motion restart confidence',()=>{const g=create();g.observe(s(1,0),'reset');g.observe(s(2,1),'right');assert(g.observe(s(3,2),'right'));assert(!g.observe(s(4,1),'left'));assert(!g.observe(s(5,0),'reset'));assert(!g.observe(s(6,0),'left'));assert(!g.observe(s(7,-1),'left'));assert(g.observe(s(8,-2),'left'))});
test('duplicate and nonconsecutive revisions never extend streak',()=>{const g=create();g.observe(s(1,0),'reset');g.observe(s(2,1),'right');assert(!g.observe(s(2,1),'right'));assert(!g.observe(s(4,3),'right'));assert(!g.observe(s(5,4),'right'));assert(g.observe(s(6,5),'right'));g.reset();assert(!g.observe(s(7,6),'right'))});
test('copies camera and validates bounded threshold',()=>{const g=create(),x=s(1,0);g.observe(x,'reset');x.camera.x=1;assert(!g.observe(s(2,1),'right'));assert(g.observe(s(3,2),'right'));assert.throws(()=>create(0));assert.throws(()=>create(9));assert.throws(()=>g.observe({revision:4,camera:{x:NaN}},'right'))});
