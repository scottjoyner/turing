// R49: exact, bounded reduction over an immutable R48 catalog view.
const SHA=/^[0-9a-f]{64}$/;
const valid=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isInteger(x)&&x>=-2176&&x<=2176);
export async function aggregateRegion(world,{min,max,head,maxQueries=256,maxVoxels=524288}){
 if(!world||typeof world.query!=='function'||!valid(min)||!valid(max)||min.some((x,i)=>x>=max[i])||!head||head.seq!==1||typeof head.tag!=='string'||!SHA.test(head.tag)||!Number.isInteger(maxQueries)||maxQueries<1||maxQueries>4096||!Number.isInteger(maxVoxels)||maxVoxels<1||maxVoxels>524288)throw Error('aggregate contract');
 const trusted={seq:head.seq,tag:head.tag},stack=[[...min,...max]];let queries=0,leaves=0,splits=0,occupiedVoxels=0,observations=0,verifiedPartitionVisits=0;
 while(stack.length){
  if(++queries>maxQueries)throw Error('aggregate query budget');
  const b=stack.pop(),lo=b.slice(0,3),hi=b.slice(3);let r;
  try{r=await world.query({min:[...lo],max:[...hi],limit:4096});}
  catch(e){
   if(!(e instanceof Error)||e.message!=='query capacity')throw e;
   const widths=hi.map((x,i)=>x-lo[i]),axis=widths.indexOf(Math.max(...widths));if(widths[axis]<2)throw Error('unsplittable capacity');
   const mid=lo[axis]+Math.floor(widths[axis]/2),left=[...hi],right=[...lo];left[axis]=mid;right[axis]=mid;stack.push([...right,...hi],[...lo,...left]);splits++;continue;
  }
  if(!r||r.head?.seq!==trusted.seq||r.head?.tag!==trusted.tag||!Array.isArray(r.voxels)||r.voxels.length>4096||!Number.isInteger(r.verifiedPartitions)||r.verifiedPartitions<0||r.verifiedPartitions>8||(r.voxels.length&&r.verifiedPartitions===0))throw Error('aggregate response');
  let prev=null;for(const v of r.voxels){
   if(!Array.isArray(v)||v.length!==4||v.slice(0,3).some((x,i)=>!Number.isInteger(x)||x<lo[i]||x>=hi[i])||!Number.isInteger(v[3])||v[3]<1||v[3]>65536)throw Error('aggregate voxel');
   if(prev&&(v[2]-prev[2]||v[1]-prev[1]||v[0]-prev[0])<=0)throw Error('aggregate order');prev=v;
   if(++occupiedVoxels>maxVoxels)throw Error('aggregate voxel budget');observations+=v[3];
  }
  leaves++;verifiedPartitionVisits+=r.verifiedPartitions;
 }
 return {head:trusted,occupiedVoxels,observations,queries,leaves,splits,verifiedPartitionVisits};
}
