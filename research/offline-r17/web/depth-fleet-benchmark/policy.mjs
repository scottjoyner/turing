import {createStore} from '../depth-large-store/store.mjs';
const LIMIT=4096, CUTS=[0,1,8,27,64,216,512,1728,4096];
const xyz=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isInteger(v[i])&&v[i]>=-128&&v[i]<=128);
export function region(input){
 const {min,max,limit=LIMIT}=input??{};
 if(!xyz(min)||!xyz(max)||min.some((x,i)=>x>=max[i])||!Number.isInteger(limit)||limit<1||limit>LIMIT)throw Error('query bounds');
 return {min:[...min],max:[...max],limit,volume:max.reduce((n,x,i)=>n*(x-min[i]),1)};
}
export function chooseCut(samples){
 if(!Array.isArray(samples)||!samples.length||samples.length>512)throw Error('calibration budget');
 const data=samples.map(s=>{if(!Number.isInteger(s?.volume)||s.volume<1||s.volume>LIMIT||![s.pointNs,s.clipNs].every(n=>Number.isFinite(n)&&n>=0&&n<=1e9))throw Error('calibration sample');return s;});
 const costs=CUTS.map(cut=>({cut,ns:data.reduce((n,s)=>n+(s.volume<=cut?s.pointNs:s.clipNs),0)}));
 costs.sort((a,b)=>a.ns-b.ns||a.cut-b.cut);
 return Object.freeze({cut:costs[0].cut,estimatedNs:costs[0].ns,baselineNs:costs.find(x=>x.cut===0).ns});
}
// Experimental explicit local policy. Default stays clip. No automatic promotion.
export async function openPolicyView({journal,checkpointDir,head,cut=0}){
 if(!CUTS.includes(cut))throw Error('policy cut');
 const trusted={seq:head?.seq,tag:head?.tag},store=await createStore({journal,dir:checkpointDir}),v=await store.view(trusted),state=v.snapshot();
 function query(input,strategy='policy'){
  const b=region(input);
  if(!['policy','point','clip','r52a'].includes(strategy))throw Error('query strategy');
  const path=strategy==='policy'?(b.volume<=cut?'point':'clip'):strategy==='r52a'?(b.volume*4<=state.chunks?'point':'clip'):strategy;
  if(path==='point'&&b.volume>LIMIT)throw Error('point budget');
  let voxels,visits;
  if(path==='point'){voxels=[];for(let z=b.min[2];z<b.max[2];z++)for(let y=b.min[1];y<b.max[1];y++)for(let x=b.min[0];x<b.max[0];x++){const n=v.countAt(x,y,z);if(n){if(voxels.length===b.limit)throw Error('query capacity');voxels.push([x,y,z,n]);}}visits=b.volume;}
  else{const r=v.query(b);voxels=r.voxels;visits=r.scannedCounters;}
  return {head:{...trusted},stateHash:state.stateHash,voxels,path,visits};
 }
 return Object.freeze({summary:()=>structuredClone({head:trusted,state}),query});
}
