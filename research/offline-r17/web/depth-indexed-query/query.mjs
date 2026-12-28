import {createJournal} from '../depth-large/journal.mjs';
const HEADER=84,STRIDE=2052,MAX=HEADER+128*STRIDE;
const bounds=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
// Private immutable binary view. Full checkpoint authentication precedes indexing.
export async function openIndexedView(config,input,expected){
 if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<HEADER||input.length>MAX)throw Error('checkpoint bytes');
 const bytes=new Uint8Array(input),trusted={seq:expected?.seq,tag:expected?.tag},j=await createJournal(config),r=await j.recoverCheckpoint(bytes,trusted),state=r.state,head=r.head;
 const view=new DataView(bytes.buffer),index=new Uint8Array(32768),ids=new Uint16Array(state.chunks);
 for(let i=0;i<state.chunks;i++){const id=view.getUint32(HEADER+i*STRIDE,true);if(id>=index.length||index[id])throw Error('index invariant');index[id]=i+1;ids[i]=id;}
 function query({min,max,limit=4096,strategy='auto'}={}){
  if(!bounds(min)||!bounds(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(limit)||limit<1||limit>4096)throw Error('query bounds');
  if(!['auto','indexed','scan'].includes(strategy))throw Error('query strategy');
  const lo=min.map(x=>(x>>3)+16),hi=max.map(x=>((x-1)>>3)+16),volume=hi.reduce((n,x,i)=>n*(x-lo[i]+1),1);
  const path=strategy==='auto'?(volume<state.chunks?'indexed':'scan'):strategy;
  if(path==='indexed'&&volume>128)throw Error('index probe budget');
  const voxels=[];let probes=0,intersectingChunks=0,countersVisited=0;
  function visit(id,i){
   const x0=((id&31)-16)*8,y0=(((id>>5)&31)-16)*8,z0=((id>>10)-16)*8;
   const x1=Math.max(min[0],x0),x2=Math.min(max[0],x0+8),y1=Math.max(min[1],y0),y2=Math.min(max[1],y0+8),z1=Math.max(min[2],z0),z2=Math.min(max[2],z0+8);
   if(x1>=x2||y1>=y2||z1>=z2)return;
   intersectingChunks++;
   const off=HEADER+i*STRIDE+4;
   for(let z=z1;z<z2;z++)for(let y=y1;y<y2;y++)for(let x=x1;x<x2;x++){
    const n=view.getUint32(off+4*((z-z0)*64+(y-y0)*8+x-x0),true);countersVisited++;
    if(n){if(voxels.length===limit)throw Error('query capacity');voxels.push([x,y,z,n]);}
   }
  }
  if(path==='indexed'){
   for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){const id=z*1024+y*32+x,i=index[id];probes++;if(i)visit(id,i-1);}
  }else for(let i=0;i<ids.length;i++){probes++;visit(ids[i],i);}
  voxels.sort(order);return {head:{...head},stateHash:state.stateHash,voxels,path,metrics:{probes,intersectingChunks,countersVisited}};
 }
 return Object.freeze({summary:()=>structuredClone({head,state,indexBytes:index.byteLength+ids.byteLength}),query});
}
