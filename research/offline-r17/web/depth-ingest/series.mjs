import {digest,parse} from './format.mjs';
const SHA=/^[a-f0-9]{64}$/,hash=x=>digest(new TextEncoder().encode(JSON.stringify(x)));
const copy=(b,max)=>{if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<8||b.length>max)throw Error('binary budget');return new Uint8Array(b);};
// Replay bounded admitted frames into a fresh instance; commit only after all checks.
export async function createSeries(moduleBytes,moduleHash){
 const bin=copy(moduleBytes,65536);if(typeof moduleHash!=='string'||!SHA.test(moduleHash)||await digest(bin)!==moduleHash)throw Error('module digest');
 const module=await WebAssembly.compile(bin);if(WebAssembly.Module.imports(module).length)throw Error('module imports');
 async function reconstruct(frames){
  const m=(await WebAssembly.instantiate(module)).exports;
  if(!(m.memory instanceof WebAssembly.Memory)||m.memory.buffer.byteLength!==1048576||['reset','put_depth','put_pose','fuse','count','coarse','extract_surface','surface_coord'].some(k=>typeof m[k]!=='function'))throw Error('fusion ABI');
  m.reset();const accepted=[];
  for(const f of frames){f.pose.forEach((x,i)=>{if(m.put_pose(i,x)!==0)throw Error('pose admission');});f.depth.forEach((x,i)=>{if(m.put_depth(i,x)!==0)throw Error('depth admission');});const n=m.fuse(f.width,f.height,f.fx,f.fy,f.cx,f.cy,f.cell);if(n<0||n>f.depth.length)throw Error('fusion');accepted.push(n);}
  const voxels=[];let observations=0;
  for(let z=0;z<32;z++)for(let y=0;y<32;y++)for(let x=0;x<32;x++){const n=m.count(x,y,z);if(n<0)throw Error('voxel');if(n){voxels.push([x,y,z,n]);observations+=n;}}
  if(observations!==accepted.reduce((a,b)=>a+b,0))throw Error('observation conservation');
  const n=m.extract_surface();if(n<0||n>196608)throw Error('surface budget');
  const faces=Array.from({length:n},(_,i)=>Array.from({length:4},(_,j)=>m.surface_coord(i,j)));
  const coarse=Array.from({length:6},(_,level)=>{const s=32>>level,counts=[];for(let z=0;z<s;z++)for(let y=0;y<s;y++)for(let x=0;x<s;x++)counts.push(m.coarse(x,y,z,level));return counts;});
  return {accepted,voxels,faces,coarse};
 }
 let frames=[],head={seq:0,tag:await hash(['turing/depth-series/v1',moduleHash])},result=await reconstruct([]),busy=false;
 function snapshot(){return structuredClone({head,result});}
 async function append(bytes,expectedHash,expectedHead){
  if(busy)throw Error('series busy');if(!expectedHead||expectedHead.seq!==head.seq||expectedHead.tag!==head.tag)throw Error('stale head');if(frames.length>=16)throw Error('frame capacity');busy=true;
  try{
   const b=copy(bytes,16480);if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(b)!==expectedHash)throw Error('frame digest');
   const f=parse(b);if(f.seq!==frames.length+1)throw Error('sequence');if(frames.length&&f.cell!==frames[0].cell)throw Error('cell mismatch');
   const nextFrames=[...frames,f],nextResult=await reconstruct(nextFrames),stateHash=await hash(nextResult),nextHead={seq:f.seq,tag:await hash(['turing/depth-append/v1',moduleHash,head.tag,expectedHash,stateHash])};
   frames=nextFrames;result=nextResult;head=nextHead;return snapshot();
  }finally{busy=false;}
 }
 return Object.freeze({snapshot,append});
}
