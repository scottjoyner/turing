import {createTextSession} from '../learned-wide/text-session.mjs';
import {digest,snapshot} from '../tokenizer/tokenizer.mjs';
import {renderPerspective} from '../integration/perspective.mjs';
const utf=new TextEncoder(),sha=/^[a-f0-9]{64}$/;
const kinds=['graph','fusion','affine','renderer'],sizes=[131072,1048576,131072,262144];
const exportsNeeded=[['reset','input','set','add_node','run','get'],['reset','put_depth','put_pose','fuse','count','coarse','extract_surface','surface_coord','surface_count'],['reset','add','clip','coord'],['clear','triangle','framebuffer']];
const hash=async value=>digest(utf.encode(JSON.stringify(value)));
export function manifest(textHash,hashes){
 const pins=[textHash,...kinds.map(k=>hashes[k])];if(!pins.every(x=>typeof x==='string'&&sha.test(x)))throw Error('world pin');
 return utf.encode(JSON.stringify(['turing/learned-world/v1',...pins]));
}
export async function createWorld({manifestBytes,manifestHash,textArgs,modules}){
 if(typeof manifestHash!=='string'||!sha.test(manifestHash))throw Error('trusted world pin');
 const bytes=snapshot(manifestBytes,1,1024),bins=kinds.map(k=>snapshot(modules[k],8,65536));
 // Start model admission before awaiting, so it also snapshots all caller bytes.
 const textPromise=createTextSession(textArgs);textPromise.catch(()=>{});
 if(await digest(bytes)!==manifestHash)throw Error('world manifest digest');
 const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),a=JSON.parse(raw);
 if(!Array.isArray(a)||a.length!==6||a[0]!=='turing/learned-world/v1')throw Error('world manifest schema');
 const pins=Object.fromEntries(kinds.map((k,i)=>[k,a[i+2]]));
 if(raw!==new TextDecoder().decode(manifest(a[1],pins)))throw Error('world manifest canonical');
 const text=await textPromise;if(text.manifestHash!==a[1])throw Error('text manifest binding');
 const ms=[];
 for(const [i,b] of bins.entries()){
  if(await digest(b)!==pins[kinds[i]])throw Error('module digest '+kinds[i]);
  const module=await WebAssembly.compile(b);if(WebAssembly.Module.imports(module).length)throw Error('module imports');
  const m=(await WebAssembly.instantiate(module)).exports;
  if(!(m.memory instanceof WebAssembly.Memory)||!(m.memory.buffer instanceof ArrayBuffer)||m.memory.buffer.byteLength!==sizes[i]||exportsNeeded[i].some(k=>typeof m[k]!=='function'))throw Error('world ABI '+kinds[i]);ms.push(m);
 }
 const [g,f,aff,r]=ms;
 function tensor(values){const n=g.input(3,3);if(n<0)throw Error('graph budget');values.forEach((x,i)=>{if(g.set(n,i,x)!==0)throw Error('graph input')});return n;}
 async function execute(prompt){
  if(typeof prompt!=='string'||prompt.length>12)throw Error('prompt budget');
  const input=text.encode(prompt);if(input.length!==3||new Set(input).size!==3)throw Error('three distinct tokens required');
  const generated=text.generate(prompt,3),tokens=generated.tokens.slice();
  if(tokens.length!==3||new Set(tokens).size!==3||!tokens.every(t=>Number.isInteger(t)&&t>=0&&t<32))throw Error('world token policy');
  // Model output is data, not executable code. Fixed mapping and fixed graph topology.
  const source=tokens.flatMap(t=>[t%8,Math.floor(t/8),2+t%3]);
  g.reset();const x=tensor(source),m=tensor([1,0,0,1,2,0,0,0,1]),bias=tensor([-5,-3,0,-5,-3,0,-5,-3,0]);
  const product=g.add_node(2,x,m),result=g.add_node(1,product,bias);if(product<0||result<0||g.run()!==0)throw Error('graph execution');
  const positions=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>g.get(result,i*3+j)));
  if(positions.some(([x,y,z])=>![x,y,z].every(Number.isInteger)||Math.abs(x)>5||Math.abs(y)>3||z<2||z>4))throw Error('position policy');
  f.reset();
  for(const [x,y,z] of positions){
   const pose=[1,0,0,x,0,1,0,y,0,0,1,0];pose.forEach((v,i)=>{if(f.put_pose(i,v)!==0)throw Error('pose')});
   if(f.put_depth(0,z)!==0||f.fuse(1,1,1,1,0,0,1)!==1)throw Error('fusion');
  }
  const voxels=positions.map(([x,y,z])=>[x+16,y+16,z+16,f.count(x+16,y+16,z+16)]);
  if(voxels.some(v=>v[3]!==1)||f.coarse(0,0,0,5)!==3)throw Error('occupancy');
  const n=f.extract_surface();if(n<1||n>18)throw Error('mesh budget');
  const surface=Array.from({length:n},(_,i)=>Array.from({length:4},(_,j)=>f.surface_coord(i,j)));
  aff.reset();const camera=aff.add(-1,1,0,0,-16.5,0,1,0,-16.5,0,0,1,-10);if(camera<0)throw Error('camera');
  const geometry=renderPerspective(f,aff,r,camera,{limit:18});if(geometry.pixelWrites<1)throw Error('empty render');
  const frame=new Uint8Array(r.memory.buffer,r.framebuffer(),65536).slice();
  // All mutable WASM results have been copied before the first await in execute.
  const receipt={schema:'turing/learned-world/v1',manifestHash,promptHash:await hash(input),tokenHash:await hash(tokens),graphHash:await hash(positions),voxelHash:await hash(voxels),meshHash:await hash(surface),frameHash:await digest(frame),geometry};
  return {input,tokens,positions,voxels,surface,frame,receipt};
 }
 return Object.freeze({execute,manifestHash});
}
