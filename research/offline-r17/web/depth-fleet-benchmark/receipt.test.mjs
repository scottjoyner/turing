import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chooseCut} from './policy.mjs';
import {compareReceipts} from './receipt.mjs';
const stat=n=>({samples:Array(7).fill(n),medianNs:n,minNs:n,maxNs:n});
function fixture(){
 const results=[4,16].map(frames=>{
  const calibrationSamples=Array.from({length:96},(_,i)=>({volume:i%2?64:1,pointNs:i%2?8:1,clipNs:4})),calibration={...chooseCut(calibrationSamples)};
  const stats={point:stat(180),clip:stat(100),adaptive:stat(98),r52a:stat(102),rawClip:stat(95)};
  return {frames,head:{seq:frames,tag:'a'.repeat(64)},stateHash:'b'.repeat(64),chunks:Math.ceil(frames/8)*64,voxels:frames*4096,trainQueries:96,holdoutQueries:96,oracleComparisons:100,calibration,calibrationSamples,sourceUnchanged:true,query:{rounds:7,repetitions:16,queriesPerRound:96,order:Array.from({length:7},()=>Object.keys(stats)),stats,adaptiveVsBestFixed:1-98/95,decision:'retain-clip'},open:{rounds:7,order:Array.from({length:7},()=>['checkpoint','replay']),stats:{checkpoint:stat(110),replay:stat(100)},checkpointReplayRatio:1.1}};
 });
 return {schema:'turing/fleet-spatial-qualification/v1',scope:'synthetic-local-CPU-WASM',status:'PASS',productionAdmission:'HOLD',host:'fixture',platform:'linux',arch:'x64',node:'v22',moduleHash:'c'.repeat(64),results};
}
test('two comparable receipts retain safe fixed default and never promote automatically',()=>{
 const a=fixture(),b=fixture(),c=compareReceipts([a,b]);assert.equal(c.promotion,false);assert.equal(c.defaultQueryStrategy,'clip');assert.equal(c.productionAdmission,'HOLD');assert.ok(c.workloads.every(w=>w.decision==='retain-clip'));
});
test('receipt arithmetic, workload identity and runtime identity fail closed',()=>{
 const a=fixture();
 for(const [change,reason] of [
  [d=>d.results[0].query.stats.clip.medianNs=1,/timing statistics/],
  [d=>d.results[0].query.decision='candidate-for-repeat',/derived result/],
  [d=>d.results[0].head.tag='d'.repeat(64),/workload identity/],
  [d=>d.moduleHash='d'.repeat(64),/runtime identity/],
  [d=>d.results[0].calibration.cut=4096,/calibration mismatch/],
  [d=>d.results[0].query.order[0]=Array(5).fill('point'),/execution order/],
  [d=>d.results[0].sourceUnchanged=false,/workload evidence/]
 ]){const b=fixture();change(b);assert.throws(()=>compareReceipts([a,b]),reason);}
});
