// Local microbenchmark of the two independent result checks; not receipt latency.
import assert from 'node:assert/strict';
import {compute,verifyReachabilityResult} from './execution.mjs';
import {summarize,timed} from './measurement.mjs';
const id=i=>i.toString(16).padStart(32,'0');
const rows=[];
for(const size of [16,64,128])for(const h of [0,2,8]){
  const nodes=Array.from({length:size},(_,i)=>id(i)),q={schema:'turing.reachability.v1',job_id:id(999),nodes,edges:nodes.flatMap((a,i)=>[[a,nodes[(i+1)%size]],[a,nodes[(i+7)%size]]]),roots:[nodes[0]],max_hops:h};
  const candidate=compute(q),encoded=JSON.stringify(candidate);
  const methods={bfs:()=>{if(JSON.stringify(compute(q))!==encoded)throw Error('BFS parity');},certificate:()=>verifyReachabilityResult(q,candidate)};
  assert.deepEqual(methods.certificate(),candidate);
  for(const fn of Object.values(methods))for(let i=0;i<200;i++)fn();
  const samples={bfs:[],certificate:[]};
  for(let r=0;r<5;r++)for(const name of r%2?['certificate','bfs']:['bfs','certificate'])for(let i=0;i<200;i++)samples[name].push(timed(methods[name]).ns);
  rows.push({nodes:size,edges:q.edges.length,max_hops:h,reachable:candidate.reachable.length,summaries:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,summarize(v)])),samples});
}
console.log(JSON.stringify({schema:'turing.verification-microbenchmark.v1',node:process.version,platform:process.platform,arch:process.arch,rows},null,2));
