import {digest,parse} from '../depth-ingest/format.mjs';
const SHA=/^[a-f0-9]{64}$/,hash=x=>digest(new TextEncoder().encode(JSON.stringify(x)));
const copy=(b,min,max)=>{if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<min||b.length>max)throw Error('binary budget');return new Uint8Array(b);};
export async function createSeries(moduleBytes,moduleHash){
 const bin=copy(moduleBytes,8,65536);if(typeof moduleHash!=='string'||!SHA.test(moduleHash)||await digest(bin)!==moduleHash)throw Error('module digest');
 const module=await WebAssembly.compile(bin);if(WebAssembly.Module.imports(module).length)throw Error('module imports');
 const m=(await WebAssembly.instantiate(module)).exports;
 if(!(m.memory instanceof WebAssembly.Memory)||!(m.memory.buffer instanceof ArrayBuffer)||m.memory.buffer.byteLength!==2097152||['reset','begin_frame','put_depth','put_pose','stage_frame','commit_frame','abort_frame','count','coarse','extract_surface','surface_coord'].some(k=>typeof m[k]!=='function'))throw Error('fusion ABI');
 m.reset();
 function collect(accepted){
  const voxels=[];let observations=0;
  for(let z=0;z<32;z++)for(let y=0;y<32;y++)for(let x=0;x<32;x++){const n=m.count(x,y,z);if(n<0||n>65536)throw Error('voxel');if(n){voxels.push([x,y,z,n]);observations+=n;}}
  if(observations!==accepted.reduce((a,b)=>a+b,0))throw Error('observation conservation');
  const n=m.extract_surface();if(n<0||n>196608)throw Error('surface budget');
  const faces=Array.from({length:n},(_,i)=>Array.from({length:4},(_,j)=>m.surface_coord(i,j)));
  const coarse=Array.from({length:6},(_,level)=>{const s=32>>level,counts=[];for(let z=0;z<s;z++)for(let y=0;y<s;y++)for(let x=0;x<s;x++)counts.push(m.coarse(x,y,z,level));return counts;});
  return {accepted,voxels,faces,coarse};
 }
 let cell=null,head={seq:0,tag:await hash(['turing/depth-incremental/v1',moduleHash])},result=collect([]),busy=false,projected=0;
 function snapshot(){return structuredClone({head,result});}
 function metrics(){return {committedFrames:head.seq,projectedSamples:projected,linearMemoryBytes:m.memory.buffer.byteLength};}
 async function append(bytes,expectedHash,expectedHead){
  if(busy)throw Error('series busy');if(!expectedHead||expectedHead.seq!==head.seq||expectedHead.tag!==head.tag)throw Error('stale head');if(head.seq>=16)throw Error('frame capacity');busy=true;
  try{
   const b=copy(bytes,100,16480);if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(b)!==expectedHash)throw Error('frame digest');
   const f=parse(b);if(f.seq!==head.seq+1)throw Error('sequence');if(cell!==null&&f.cell!==cell)throw Error('cell mismatch');
   if(m.begin_frame()!==0)throw Error('stage admission');
   f.pose.forEach((x,i)=>{if(m.put_pose(i,x)!==0)throw Error('pose admission');});f.depth.forEach((x,i)=>{if(m.put_depth(i,x)!==0)throw Error('depth admission');});
   const n=m.stage_frame(f.width,f.height,f.fx,f.fy,f.cx,f.cy,f.cell);if(n<0||n>f.depth.length)throw Error('fusion stage');
   const nextResult=collect([...result.accepted,n]),stateHash=await hash(nextResult),nextHead={seq:f.seq,tag:await hash(['turing/depth-incremental-append/v1',moduleHash,head.tag,expectedHash,stateHash])};
   const output=structuredClone({head:nextHead,result:nextResult});
   if(m.commit_frame()!==0)throw Error('fusion commit');
   cell=f.cell;result=nextResult;head=nextHead;projected+=f.depth.length;return output;
  }finally{m.abort_frame();busy=false;}
 }
 return Object.freeze({snapshot,append,metrics});
}
