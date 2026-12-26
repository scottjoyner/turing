import {createJournal} from './journal.mjs';
const HEADER=84,STRIDE=2052,MAX_BYTES=HEADER+128*STRIDE;
const bound=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
// Immutable exact-head view. Authenticate once; reopen against a new trusted head for freshness.
export async function openCheckpointView(config,input,expected){
 if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<HEADER||input.length>MAX_BYTES)throw Error('checkpoint bytes');
 const bytes=new Uint8Array(input),trusted={seq:expected?.seq,tag:expected?.tag};
 const journal=await createJournal(config),verified=await journal.recoverCheckpoint(bytes,trusted);
 const view=new DataView(bytes.buffer),state=verified.state,head=verified.head;
 function query({min,max,limit=4096}={}){
  if(!bound(min)||!bound(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(limit)||limit<1||limit>4096)throw Error('query bounds');
  const voxels=[];let intersectingChunks=0,countersVisited=0;
  for(let i=0;i<state.chunks;i++){
   const offset=HEADER+i*STRIDE,id=view.getUint32(offset,true),o=[((id&31)-16)*8,(((id>>5)&31)-16)*8,((id>>10)-16)*8];
   const lo=o.map((x,k)=>Math.max(x,min[k])),hi=o.map((x,k)=>Math.min(x+8,max[k]));
   if(lo.some((x,k)=>x>=hi[k]))continue;
   intersectingChunks++;
   for(let z=lo[2];z<hi[2];z++)for(let y=lo[1];y<hi[1];y++)for(let x=lo[0];x<hi[0];x++){
    const slot=(z-o[2])*64+(y-o[1])*8+x-o[0],n=view.getUint32(offset+4+slot*4,true);countersVisited++;
    if(n){if(voxels.length===limit)throw Error('query capacity');voxels.push([x,y,z,n]);}
   }
  }
  voxels.sort(order);
  return {head:{...head},stateHash:state.stateHash,voxels,metrics:{chunksConsidered:state.chunks,intersectingChunks,countersVisited}};
 }
 return Object.freeze({summary:()=>structuredClone({head,state}),query});
}
