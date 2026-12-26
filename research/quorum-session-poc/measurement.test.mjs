import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize,workPattern,timed} from './measurement.mjs';
test('timing distribution uses nearest rank and does not mutate input',()=>{const a=[10,1,3,2];assert.deepEqual(summarize(a),{count:4,total_ns:16,p50_ns:2,p95_ns:10,min_ns:1,max_ns:10});assert.deepEqual(a,[10,1,3,2]);});
test('invalid intervals and aggregate overflow are rejected',()=>{for(const a of [[],[-1],[Infinity],[1.5],[Number.MAX_SAFE_INTEGER,1],Array(4097).fill(1)])assert.throws(()=>summarize(a));});
test('workload patterns are deterministic and bounded',()=>{assert.deepEqual(workPattern('repeat',5),[0,0,0,0,0]);assert.deepEqual(workPattern('cycle',5),[0,1,2,3,0]);assert.deepEqual(workPattern('unique',5),[0,1,2,3,4]);assert.throws(()=>workPattern('unique',65));});
test('timed preserves result and refuses regressed clock',()=>{let n=0n;assert.deepEqual(timed(()=>42,()=>n++),{value:42,ns:1});assert.throws(()=>timed(()=>42,()=>n--));assert.throws(()=>timed(()=>{throw Error('failure')},()=>n++),/failure/);});
