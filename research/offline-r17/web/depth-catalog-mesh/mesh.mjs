import {openCatalogSurface} from '../depth-catalog-geometry/surface.mjs';
const MIN=-2176,MAX=2176,STEP=8,MAX_TILES=128,MAX_FACES=32768,MAX_VERTICES=65536;
const valid=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=MIN&&v[i]<=MAX);
const budget=(v,max)=>Number.isInteger(v)&&v>=1&&v<=max;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
const corners=[
 [[0,0,0],[0,0,1],[0,1,1],[0,1,0]],
 [[1,0,0],[1,1,0],[1,1,1],[1,0,1]],
 [[0,0,0],[1,0,0],[1,0,1],[0,0,1]],
 [[0,1,0],[0,1,1],[1,1,1],[1,1,0]],
 [[0,0,0],[0,1,0],[1,1,0],[1,0,0]],
 [[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
];
// Global grid-aligned nonoverlapping core ownership; each surface query adds its own halo.
export async function openCatalogMesh(config){
 const expected={seq:config.expectedHead?.seq,tag:config.expectedHead?.tag};
 return meshFromSurface(await openCatalogSurface(config),expected);
}
// Pure mesh construction over a caller-admitted surface; no authorization here.
export function meshFromSurface(surface,expectedHead){
 const expected={...expectedHead};
 async function mesh({min,max,tileLimit=MAX_TILES,faceLimit=MAX_FACES,vertexLimit=MAX_VERTICES}={}){
  if(!valid(min)||!valid(max)||min.some((v,i)=>v>=max[i])||!budget(tileLimit,MAX_TILES)||!budget(faceLimit,MAX_FACES)||!budget(vertexLimit,MAX_VERTICES))throw Error('mesh bounds or budget');
  min=[...min];max=[...max];
  const lo=min.map(x=>Math.floor(x/STEP)),hi=max.map(x=>Math.floor((x-1)/STEP));
  const tileCount=hi.reduce((n,x,i)=>n*(x-lo[i]+1),1);
  if(tileCount>tileLimit)throw Error('mesh tile capacity');
  const faces=[],metrics={tiles:0,coreVoxels:0,haloRows:0,neighborChecks:0,suppressed:0,partitionVerifications:0,scannedCounters:0,projectedSamples:0};
  for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){
   const p=[x*STEP,y*STEP,z*STEP],a=p.map((v,i)=>Math.max(v,min[i])),b=p.map((v,i)=>Math.min(v+STEP,max[i]));
   const r=await surface.surface({min:a,max:b});if(!same(r.head,expected))throw Error('mesh head mismatch');
   if(faces.length+r.faces.length>faceLimit)throw Error('mesh face capacity');
   for(const f of r.faces)faces.push(f);
   metrics.tiles++;metrics.coreVoxels+=r.metrics.coreVoxels;metrics.haloRows+=r.metrics.haloVoxels;metrics.neighborChecks+=r.metrics.neighborChecks;metrics.suppressed+=r.metrics.suppressed;metrics.partitionVerifications+=r.metrics.verifiedPartitions;metrics.scannedCounters+=r.metrics.scannedCounters;metrics.projectedSamples+=r.metrics.projectedSamples;
  }
  faces.sort(order);
  const ids=new Map(),positions=[],indices=[];
  for(let i=0;i<faces.length;i++){
   const [x,y,z,d]=faces[i];if(i&&order(faces[i-1],faces[i])===0)throw Error('duplicate owned face');
   const v=corners[d].map(([dx,dy,dz])=>{
    const p=[x+dx,y+dy,z+dz],k=p.join(',');let n=ids.get(k);
    if(n===undefined){n=ids.size;if(n>=vertexLimit)throw Error('mesh vertex capacity');ids.set(k,n);positions.push(...p);}
    return n;
   });
   indices.push(v[0],v[1],v[2],v[0],v[2],v[3]);
  }
  const vertices=Int16Array.from(positions),triangles=Uint32Array.from(indices),faceRows=Int16Array.from(faces.flat());
  return {head:{...expected},cell:surface.manifest().cell,vertices,triangles,faceRows,metrics:{...metrics,faces:faces.length,vertices:ids.size,triangles:indices.length/3,payloadBytes:vertices.byteLength+triangles.byteLength+faceRows.byteLength}};
 }
 return Object.freeze({manifest:()=>surface.manifest(),mesh});
}
