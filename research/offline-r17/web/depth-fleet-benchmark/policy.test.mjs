import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chooseCut,region} from './policy.mjs';
test('calibration finds exact best bounded threshold and ties prefer clip',()=>{
 assert.equal(chooseCut([{volume:1,pointNs:2,clipNs:9},{volume:8,pointNs:5,clipNs:10},{volume:27,pointNs:30,clipNs:9}]).cut,8);
 assert.equal(chooseCut([{volume:1,pointNs:2,clipNs:2}]).cut,0);
 assert.equal(chooseCut([{volume:1,pointNs:5,clipNs:2}]).cut,0);
});
test('calibration and query bounds fail closed',()=>{
 for(const s of [[],[{volume:0,pointNs:1,clipNs:1}],[{volume:1,pointNs:NaN,clipNs:1}],[{volume:1,pointNs:-1,clipNs:1}],Array(513).fill({volume:1,pointNs:1,clipNs:1})])assert.throws(()=>chooseCut(s),/calibration/);
 assert.equal(region({min:[-128,0,0],max:[-127,1,1]}).volume,1);
 for(const b of [{min:[0,,0],max:[1,1,1]},{min:[0,0,0],max:[0,1,1]},{min:[-129,0,0],max:[1,1,1]},{min:[0,0,0],max:[1,1,1],limit:4097}])assert.throws(()=>region(b),/query bounds/);
});
