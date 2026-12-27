import {createJournal} from '../depth-large/journal.mjs';
const HEADER=84,STRIDE=2052,S=9,N=S*S*S,MAX=HEADER+128*STRIDE;
const bound=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
const at=(x,y,z)=>z*S*S+y*S+x;
function sum(a,l,h){let total=0;for(let mask=0;mask<8;mask++){const x=mask&1?l[0]:h[0],y=mask&2?l[1]:h[1],z=mask&4?l[2]:h[2];total+=((mask===1||mask===2||mask===4||mask===7)?-1:1)*a[at(x,y,z)];}return total;}
export async function openHybrid(config,input,expected,{maxCacheBytes=1009236}={}){
 if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<HEADER||input.length>MAX||!Number.isInteger(maxCacheBytes)||maxCacheBytes<0||maxCacheBytes>1009236)throw Error('prefix contract');
 const bytes=new Uint8Array(input),trusted={seq:expected?.seq,tag:expected?.tag};
 const {head,state}=await (await createJournal(config)).recoverCheckpoint(bytes,trusted),cacheBytes=state.chunks*N*8+bytes.length;
 if(cacheBytes>maxCacheBytes)throw Error('prefix cache budget');
 const v=new DataView(bytes.buffer),chunks=[];let occupied=0,observations=0;
 for(let i=0;i<state.chunks;i++){
  const off=HEADER+i*STRIDE,id=v.getUint32(off,true),o=[((id&31)-16)*8,(((id>>5)&31)-16)*8,((id>>10)-16)*8],a=new Uint32Array(N),b=new Uint32Array(N);
  for(let z=1;z<=8;z++)for(let y=1;y<=8;y++)for(let x=1;x<=8;x++){const n=v.getUint32(off+4+4*((z-1)*64+(y-1)*8+x-1),true);a[at(x,y,z)]=n?1:0;b[at(x,y,z)]=n;}
  for(const p of [a,b]){
   for(let z=1;z<=8;z++)for(let y=1;y<=8;y++)for(let x=1;x<=8;x++)p[at(x,y,z)]+=p[at(x-1,y,z)];
   for(let z=1;z<=8;z++)for(let y=1;y<=8;y++)for(let x=1;x<=8;x++)p[at(x,y,z)]+=p[at(x,y-1,z)];
   for(let z=1;z<=8;z++)for(let y=1;y<=8;y++)for(let x=1;x<=8;x++)p[at(x,y,z)]+=p[at(x,y,z-1)];
  }
  occupied+=a[N-1];observations+=b[N-1];chunks.push({o,a,b,off});
 }
 if(occupied!==state.occupied||observations!==state.observations)throw Error('prefix conservation');
 function reduce({min,max,maxReads=65536}={}){
  if(!bound(min)||!bound(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(maxReads)||maxReads<1||maxReads>65536)throw Error('prefix bounds');
  let occupied=0,observations=0,intersectingChunks=0,prefixReads=0,rawCounterReads=0,scanChunks=0,prefixChunks=0;
  for(const {o,a,b,off} of chunks){
   const l=o.map((x,k)=>Math.max(0,min[k]-x)),h=o.map((x,k)=>Math.min(8,max[k]-x));
   if(l.some((x,k)=>x>=h[k]))continue;
   const volume=h.reduce((n,x,k)=>n*(x-l[k]),1),cost=Math.min(volume,16);
   if(prefixReads+rawCounterReads+cost>maxReads)throw Error('hybrid read budget');
   if(volume<=16){
    scanChunks++;
    for(let z=l[2];z<h[2];z++)for(let y=l[1];y<h[1];y++)for(let x=l[0];x<h[0];x++){
     const n=v.getUint32(off+4+4*(64*z+8*y+x),true);rawCounterReads++;if(n){occupied++;observations+=n;}
    }
   }else{
    prefixChunks++;const n=sum(a,l,h),m=sum(b,l,h);if(n<0||m<n)throw Error('prefix conservation');
    occupied+=n;observations+=m;prefixReads+=16;
   }
   intersectingChunks++;
  }
  if(occupied>state.occupied||observations>state.observations)throw Error('prefix conservation');
  return {head:{...head},stateHash:state.stateHash,occupied,observations,metrics:{chunkHeaders:chunks.length,intersectingChunks,prefixReads,rawCounterReads,scanChunks,prefixChunks,cacheBytes}};
 }
 return Object.freeze({summary:()=>structuredClone({head,state,cacheBytes,buildCounterReads:state.chunks*512}),reduce});
}
