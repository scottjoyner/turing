import {createStore} from '../depth-large-store/store.mjs';
const MAX_POINTS=4096,MAX_ROWS=4096,POINT_WEIGHT=4;
const valid=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
function bounds(input){
 const {min,max,limit=MAX_ROWS,strategy='auto'}=input??{};
 if(!valid(min)||!valid(max)||min.some((v,i)=>v>=max[i])||!Number.isInteger(limit)||limit<1||limit>MAX_ROWS||!['auto','point','clip'].includes(strategy))throw Error('query bounds');
 return {min:[...min],max:[...max],limit,strategy,volume:max.reduce((n,v,i)=>n*(v-min[i]),1)};
}
// This is an explicit operation-count heuristic, not a latency prediction.
// Authentication is done once at open; no live disk freshness claim afterward.
export async function openAdaptiveView({journal,checkpointDir,head}){
 const trusted={seq:head?.seq,tag:head?.tag},store=await createStore({journal,dir:checkpointDir}),view=await store.view(trusted),state=view.snapshot();
 function query(input){
  const b=bounds(input),pointCost=b.volume*POINT_WEIGHT,clipLowerBound=state.chunks,clipUpperBound=state.chunks+Math.min(b.volume,state.chunks*512);
  const strategy=b.strategy==='auto'?(b.volume<=MAX_POINTS&&pointCost<=clipLowerBound?'point':'clip'):b.strategy;
  if(strategy==='point'&&b.volume>MAX_POINTS)throw Error('point budget');
  let voxels,pointLookups=0,chunkHeaders=0,intersectingChunks=0,counters=0;
  if(strategy==='point'){
   voxels=[];for(let z=b.min[2];z<b.max[2];z++)for(let y=b.min[1];y<b.max[1];y++)for(let x=b.min[0];x<b.max[0];x++){
    const n=view.countAt(x,y,z);pointLookups++;if(n){if(voxels.length===b.limit)throw Error('query capacity');voxels.push([x,y,z,n]);}
   }
  }else{
   const r=view.query(b);voxels=r.voxels;chunkHeaders=state.chunks;intersectingChunks=r.scannedChunks;counters=r.scannedCounters;
  }
  return {head:{...trusted},stateHash:state.stateHash,voxels,strategy,estimate:{volume:b.volume,pointCost,clipLowerBound,clipUpperBound},work:{pointLookups,chunkHeaders,intersectingChunks,counters,weightedUnits:pointLookups*POINT_WEIGHT+chunkHeaders+counters,projectedSamples:view.metrics().projectedSamples}};
 }
 return Object.freeze({summary:()=>structuredClone({head:trusted,state}),query});
}
