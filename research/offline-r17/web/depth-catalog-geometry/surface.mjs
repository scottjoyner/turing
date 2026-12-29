import {openLargeCatalog} from '../depth-large-catalog/catalog.mjs';
const MIN=-2176,MAX=2176,MAX_VOXELS=4096,MAX_FACES=24576;
const directions=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
const valid=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=MIN&&v[i]<=MAX);
const key=(x,y,z)=>((z-MIN)*4352+(y-MIN))*4352+x-MIN;
const inside=(x,y,z,min,max)=>x>=min[0]&&x<max[0]&&y>=min[1]&&y<max[1]&&z>=min[2]&&z<max[2];
// Faces are owned by occupied voxels in the requested core. A one-voxel halo
// provides neighboring occupancy, including across tile seams. No crop caps.
export async function openCatalogSurface(config){
 return createCatalogSurface(await openLargeCatalog(config));
}
// Geometry-only adapter; caller owns authentication and view lifetime.
export function createCatalogSurface(view){
 async function surface({min,max,faceLimit=MAX_FACES,haloLimit=MAX_VOXELS}={}){
  if(!valid(min)||!valid(max)||min.some((v,i)=>v>=max[i])||!Number.isInteger(faceLimit)||faceLimit<1||faceLimit>MAX_FACES||!Number.isInteger(haloLimit)||haloLimit<1||haloLimit>MAX_VOXELS)throw Error('surface bounds or budget');
  min=[...min];max=[...max];
  const lo=min.map(v=>Math.max(MIN,v-1)),hi=max.map(v=>Math.min(MAX,v+1));
  const q=await view.query({min:lo,max:hi,limit:haloLimit});
  const occupied=new Set(q.voxels.map(([x,y,z])=>key(x,y,z))),faces=[];
  let coreVoxels=0,neighborChecks=0,suppressed=0;
  for(const [x,y,z] of q.voxels){
   if(!inside(x,y,z,min,max))continue;
   coreVoxels++;
   for(const [d,[dx,dy,dz]] of directions.entries()){
    const nx=x+dx,ny=y+dy,nz=z+dz;
    neighborChecks++;
    if(nx>=MIN&&nx<MAX&&ny>=MIN&&ny<MAX&&nz>=MIN&&nz<MAX&&occupied.has(key(nx,ny,nz))){suppressed++;continue;}
    if(faces.length===faceLimit)throw Error('surface face capacity');
    faces.push([x,y,z,d]);
   }
  }
  return {head:{...q.head},faces,metrics:{coreVoxels,haloVoxels:q.voxels.length,neighborChecks,suppressed,verifiedPartitions:q.verifiedPartitions,scannedCounters:q.scannedCounters,projectedSamples:q.projectedSamples}};
 }
 return Object.freeze({manifest:()=>view.manifest(),surface});
}
