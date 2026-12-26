import {createJournal} from '../depth-large/journal.mjs';
const HEADER=84,STRIDE=2052,MAX=HEADER+128*STRIDE;
const bound=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
// An immutable, authenticated checkpoint. Reduce counters directly without voxel rows.
export async function openReduction(config,input,expected){
 if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<HEADER||input.length>MAX)throw Error('checkpoint bytes');
 const bytes=new Uint8Array(input),trusted={seq:expected?.seq,tag:expected?.tag};
 const journal=await createJournal(config),verified=await journal.recoverCheckpoint(bytes,trusted),{head,state}=verified;
 const view=new DataView(bytes.buffer);
 function reduce({min,max,maxCounters=65536}={}){
  if(!bound(min)||!bound(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(maxCounters)||maxCounters<1||maxCounters>65536)throw Error('reduction bounds');
  let occupied=0,observations=0,intersectingChunks=0,countersVisited=0;
  for(let i=0;i<state.chunks;i++){
   const off=HEADER+i*STRIDE,id=view.getUint32(off,true),origin=[((id&31)-16)*8,(((id>>5)&31)-16)*8,((id>>10)-16)*8];
   const lo=origin.map((x,k)=>Math.max(x,min[k])),hi=origin.map((x,k)=>Math.min(x+8,max[k]));
   if(lo.some((x,k)=>x>=hi[k]))continue;
   const cells=hi.reduce((n,x,k)=>n*(x-lo[k]),1);
   if(countersVisited+cells>maxCounters)throw Error('reduction counter budget');
   intersectingChunks++;
   for(let z=lo[2];z<hi[2];z++)for(let y=lo[1];y<hi[1];y++)for(let x=lo[0];x<hi[0];x++){
    const slot=(z-origin[2])*64+(y-origin[1])*8+x-origin[0],n=view.getUint32(off+4+slot*4,true);
    countersVisited++;if(n){occupied++;observations+=n;}
   }
  }
  if(occupied>state.occupied||observations>state.observations||min.every(x=>x===-128)&&max.every(x=>x===128)&&(occupied!==state.occupied||observations!==state.observations))throw Error('reduction conservation');
  return {head:{...head},stateHash:state.stateHash,occupied,observations,metrics:{chunkHeaders:state.chunks,intersectingChunks,countersVisited,materializedVoxelRows:0}};
 }
 return Object.freeze({summary:()=>structuredClone({head,state}),reduce});
}
