// Trusted host verifies graph provenance; the WASM kernel only computes reachability.
import {canonicalRequest,requestDigest} from './execution.mjs';
import {journalRequest} from './journal.mjs';
export const PORTABLE_CAP=538;
export function encodePortable(request){
  const q=canonicalRequest(request),idx=new Map(q.nodes.map((n,i)=>[n,i]));
  const b=Buffer.alloc(10+2*q.edges.length+q.roots.length);
  b.write('TQP1');b[4]=q.nodes.length;b[5]=q.roots.length;b[6]=q.max_hops;b.writeUInt16LE(q.edges.length,8);
  for(let i=0;i<q.edges.length;i++){b[10+2*i]=idx.get(q.edges[i][0]);b[11+2*i]=idx.get(q.edges[i][1]);}
  for(let i=0;i<q.roots.length;i++)b[10+2*q.edges.length+i]=idx.get(q.roots[i]);
  return b;
}
export async function portableKernel(bytes){
  const mod=await WebAssembly.compile(bytes);
  if(WebAssembly.Module.imports(mod).length)throw Error('portable kernel must not import host functions');
  const instance=await WebAssembly.instantiate(mod),x=instance.exports;
  if(!(x.memory instanceof WebAssembly.Memory)||x.input_cap()!==PORTABLE_CAP)throw Error('portable ABI mismatch');
  const a=x.input_ptr(),b=x.output_ptr(),mem=x.memory.buffer;
  if(a<0||b<0||a+PORTABLE_CAP>mem.byteLength||b+128>mem.byteLength||!(a+PORTABLE_CAP<=b||b+128<=a))throw Error('portable ABI buffer mismatch');
  return frame=>{
    if(!(frame instanceof Uint8Array)||frame.length>PORTABLE_CAP)throw Error('portable frame limit');
    new Uint8Array(x.memory.buffer,a,frame.length).set(frame);
    const n=x.reach(frame.length);if(n<1||n>128)throw Error('portable kernel rejected frame');
    return Buffer.from(new Uint8Array(x.memory.buffer,b,n));
  };
}
export function computePortable(kernel,request){
  const q=canonicalRequest(request),out=kernel(encodePortable(q)),roots=new Set(q.roots);
  if(out.length!==q.nodes.length)throw Error('portable result size mismatch');
  const reachable=[];
  for(let i=0;i<out.length;i++){
    const d=out[i],node_id=q.nodes[i];
    if((roots.has(node_id)&&d!==0)||(!roots.has(node_id)&&d===0)||(d!==255&&d>q.max_hops))throw Error('portable result bounds mismatch');
    if(d!==255)reachable.push({node_id,hops:d});
  }
  return {request_sha256:requestDigest(q),result:{schema:'turing.reachability-result.v1',max_hops:q.max_hops,reachable}};
}
export function computeJournalPortable(kernel,journal,query,trust){return computePortable(kernel,journalRequest(journal,query,trust));}
