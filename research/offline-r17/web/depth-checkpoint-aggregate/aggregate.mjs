// Bounded exact aggregation over the authenticated, immutable R48C checkpoint view.
import {openCheckpointView} from '../depth-large/query.mjs';
const SHA=/^[a-f0-9]{64}$/;
const bounds=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
const same=(a,b)=>a?.seq===b?.seq&&a?.tag===b?.tag;
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
export async function openAggregate(config,bytes,expectedHead){
 const view=await openCheckpointView(config,bytes,expectedHead),pinned=view.summary(),{head,state}=pinned;
 function aggregate({min,max,maxQueries=512,maxVoxels=65536}={}){
  if(!bounds(min)||!bounds(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(maxQueries)||maxQueries<1||maxQueries>4096||!Number.isInteger(maxVoxels)||maxVoxels<1||maxVoxels>65536||!SHA.test(state.stateHash))throw Error('aggregate contract');
  const stack=[[...min,...max]];let queries=0,splits=0,leaves=0,occupied=0,observations=0,successfulCounterVisits=0,successfulChunkHeaders=0,peakRows=0;
  while(stack.length){
   if(++queries>maxQueries)throw Error('aggregate query budget');
   const b=stack.pop(),lo=b.slice(0,3),hi=b.slice(3);let q;
   try{q=view.query({min:lo,max:hi,limit:4096});}catch(e){
    if(!(e instanceof Error)||e.message!=='query capacity')throw e;
    const w=hi.map((x,i)=>x-lo[i]),axis=w.indexOf(Math.max(...w));if(w[axis]<2)throw Error('unsplittable capacity');
    const mid=lo[axis]+Math.floor(w[axis]/2),l=[...hi],r=[...lo];l[axis]=mid;r[axis]=mid;stack.push([...r,...hi],[...lo,...l]);splits++;continue;
   }
   if(!same(q.head,head)||q.stateHash!==state.stateHash||!Array.isArray(q.voxels)||q.voxels.length>4096)throw Error('aggregate response');
   let prev=null;for(const v of q.voxels){
    if(!Array.isArray(v)||v.length!==4||![0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=lo[i]&&v[i]<hi[i])||!Number.isInteger(v[3])||v[3]<1||v[3]>65536||prev&&order(v,prev)<=0)throw Error('aggregate voxel');prev=v;
    if(++occupied>maxVoxels)throw Error('aggregate voxel budget');observations+=v[3];
    if(occupied>state.occupied||observations>state.observations)throw Error('aggregate conservation');
   }
   leaves++;peakRows=Math.max(peakRows,q.voxels.length);successfulCounterVisits+=q.metrics.countersVisited;successfulChunkHeaders+=q.metrics.chunksConsidered;
  }
  if(min.every(x=>x===-128)&&max.every(x=>x===128)&&(occupied!==state.occupied||observations!==state.observations))throw Error('aggregate conservation');
  return {head:{...head},stateHash:state.stateHash,occupied,observations,queries,splits,leaves,peakRows,successfulCounterVisits,successfulChunkHeaders};
 }
 return Object.freeze({summary:()=>structuredClone(pinned),aggregate});
}
