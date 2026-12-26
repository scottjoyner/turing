import {digest,parse} from '../depth-ingest/format.mjs';
const SHA=/^[a-f0-9]{64}$/,hash=x=>digest(new TextEncoder().encode(JSON.stringify(x)));
const copy=(b,min,max)=>{if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<min||b.length>max)throw Error('binary budget');return new Uint8Array(b);};
const key=p=>p.join(','),point=k=>k.split(',').map(Number),order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0];
const dirs=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]],chunk=p=>p.map(v=>Math.floor(v/8));
// Internal restore helper: seed must come from authenticated R43 recovery.
export async function createWorld(moduleBytes,moduleHash,{maxChunks=64,seed}={}){
 const restored=seed===undefined?null:structuredClone(seed);
 if(!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>64)throw Error('chunk budget');
 const bin=copy(moduleBytes,8,65536);if(typeof moduleHash!=='string'||!SHA.test(moduleHash)||await digest(bin)!==moduleHash)throw Error('module digest');
 const mod=await WebAssembly.compile(bin);if(WebAssembly.Module.imports(mod).length)throw Error('module imports');const m=(await WebAssembly.instantiate(mod)).exports;
 if(!(m.memory instanceof WebAssembly.Memory)||!(m.memory.buffer instanceof ArrayBuffer)||m.memory.buffer.byteLength!==262144||['reset','put_depth','put_pose','project','coord'].some(k=>typeof m[k]!=='function'))throw Error('project ABI');
 let counts=new Map(),cell=null,busy=false,head={seq:0,tag:await hash(['turing/depth-chunks/v1',moduleHash,maxChunks])};
 function collect(map,accepted){
  const voxels=[...map].map(([k,n])=>[...point(k),n]).sort(order),chunks=new Map(),faces=[],edges=new Set();let observations=0;
  const levels=Array.from({length:6},()=>new Map());
  for(const [x,y,z,n] of voxels){const p=[x,y,z],c=chunk(p),ck=key(c);observations+=n;chunks.set(ck,(chunks.get(ck)||0)+1);
   for(let l=0;l<6;l++){const k=key(p.map(v=>Math.floor(v/(2**l)))),a=levels[l];a.set(k,(a.get(k)||0)+1);}
   for(let d=0;d<6;d++){const q=p.map((v,i)=>v+dirs[d][i]);if(!map.has(key(q)))faces.push([...p,d]);else{const other=chunk(q);if(ck!==key(other)&&order(c,other)<0)edges.add(JSON.stringify([c,other]));}}
  }
  if(observations!==accepted.reduce((a,b)=>a+b,0))throw Error('observation conservation');
  return {accepted,voxels,faces,chunks:[...chunks].map(([k,n])=>[...point(k),n]).sort(order),edges:[...edges].map(JSON.parse).sort((a,b)=>order(a[0],b[0])||order(a[1],b[1])),coarse:levels.map(a=>[...a].map(([k,n])=>[...point(k),n]).sort(order))};
 }
 let result=collect(counts,[]);
 if(restored){
  const s=restored.snapshot,h=s.head,r=s.result;
  if(!Number.isInteger(h.seq)||h.seq<0||h.seq>16||!SHA.test(h.tag)||r.accepted.length!==h.seq||r.accepted.some(n=>!Number.isInteger(n)||n<0||n>4096)||r.voxels.length>maxChunks*512||r.chunks.length>maxChunks)throw Error('restore budget');
  if(h.seq===0?(restored.cell!==null||h.tag!==head.tag):(!Number.isFinite(restored.cell)||restored.cell<.125||restored.cell>4))throw Error('restore cell/head');
  for(const v of r.voxels){if(!Array.isArray(v)||v.length!==4||v.slice(0,3).some(x=>!Number.isInteger(x)||x< -128||x>=128)||!Number.isInteger(v[3])||v[3]<1||v[3]>65536)throw Error('restore voxel');const k=key(v.slice(0,3));if(counts.has(k))throw Error('restore duplicate');counts.set(k,v[3]);}
  result=collect(counts,r.accepted);if(result.chunks.length>maxChunks||JSON.stringify(result)!==JSON.stringify(r))throw Error('restore geometry');
  cell=restored.cell;head=h;
 }
 function snapshot(){return structuredClone({head,result});}
 async function append(bytes,expectedHash,expectedHead){
  if(busy)throw Error('world busy');if(!expectedHead||expectedHead.seq!==head.seq||expectedHead.tag!==head.tag)throw Error('stale head');if(head.seq>=16)throw Error('frame capacity');busy=true;
  try{const b=copy(bytes,100,16480);if(typeof expectedHash!=='string'||!SHA.test(expectedHash)||await digest(b)!==expectedHash)throw Error('frame digest');const f=parse(b);if(f.seq!==head.seq+1)throw Error('sequence');if(cell!==null&&cell!==f.cell)throw Error('cell mismatch');
   m.reset();f.pose.forEach((v,i)=>{if(m.put_pose(i,v)!==0)throw Error('pose admission');});f.depth.forEach((v,i)=>{if(m.put_depth(i,v)!==0)throw Error('depth admission');});const n=m.project(f.width,f.height,f.fx,f.fy,f.cx,f.cy,f.cell);if(n<0||n>f.depth.length)throw Error('projection');
   const next=new Map(counts),allocated=new Set([...next.keys()].map(k=>key(chunk(point(k)))));
   for(let i=0;i<n;i++){const p=[0,1,2].map(k=>m.coord(i,k));if(p.some(v=>!Number.isInteger(v)||v< -128||v>=128))throw Error('coordinate');allocated.add(key(chunk(p)));if(allocated.size>maxChunks)throw Error('chunk capacity');const k=key(p),v=(next.get(k)||0)+1;if(v>65536)throw Error('counter capacity');next.set(k,v);}
   const candidate=collect(next,[...result.accepted,n]),stateHash=await hash(candidate),nextHead={seq:f.seq,tag:await hash(['turing/depth-chunks-append/v1',moduleHash,head.tag,expectedHash,stateHash])};
   const output=structuredClone({head:nextHead,result:candidate});counts=next;cell=f.cell;result=candidate;head=nextHead;return output;
  }finally{m.reset();busy=false;}
 }
 return Object.freeze({append,snapshot,metrics:()=>({linearMemoryBytes:m.memory.buffer.byteLength,maxChunks,occupiedChunks:result.chunks.length,occupiedVoxels:counts.size})});
}
