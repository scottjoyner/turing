import {digest,snapshot} from '../tokenizer/tokenizer.mjs';
import {genesis,seal,verifyChain} from '../poc009/chain.mjs';
const enc=new TextEncoder(),sha=/^[a-f0-9]{64}$/;
const hash=x=>digest(enc.encode(JSON.stringify(x)));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const dirs=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
function integers(a,n,min,max){if(!Array.isArray(a)||a.length!==n)throw Error('array bounds');const b=Array.from({length:n},(_,i)=>a[i]);if(!b.every(v=>Number.isInteger(v)&&v>=min&&v<=max))throw Error('integer bounds');return b;}
function rows(a,n,width,min,max){if(!Array.isArray(a)||a.length!==n)throw Error('row bounds');return Array.from({length:n},(_,i)=>integers(a[i],width,min,max));}
// Verify structural policy and byte bindings, not that a particular model computed the result.
export async function verifyOutput(result,pin){
 if(typeof pin!=='string'||!sha.test(pin)||!result||!result.receipt)throw Error('world receipt');
 const input=integers(result.input,3,0,31),tokens=integers(result.tokens,3,0,31);if(new Set(input).size!==3||new Set(tokens).size!==3)throw Error('token policy');
 const positions=rows(result.positions,3,3,-5,5),voxels=rows(result.voxels,3,4,0,31);
 const expected=tokens.map(t=>[t%8+Math.floor(t/8)-5,2*Math.floor(t/8)-3,2+t%3]);
 if(!equal(positions,expected)||!equal(voxels,expected.map(p=>[...p.map(v=>v+16),1])))throw Error('spatial policy');
 const occupied=new Set(voxels.map(v=>v.slice(0,3).join(','))),faces=[];
 for(const [x,y,z] of voxels)for(const [d,[dx,dy,dz]] of dirs.entries())if(!occupied.has([x+dx,y+dy,z+dz].join(',')))faces.push([x,y,z,d].join(','));
 const surface=rows(result.surface,faces.length,4,0,31);if(!equal(surface.map(v=>v.join(',')).sort(),faces.sort()))throw Error('surface policy');
 const frame=snapshot(result.frame,65536,65536),g=result.receipt.geometry;
 if(!g||g.faces!==surface.length||g.triangles!==surface.length*2||!Number.isInteger(g.pixelWrites)||g.pixelWrites<1||g.pixelWrites>g.triangles*16384)throw Error('geometry bounds');
 const geometry={faces:g.faces,triangles:g.triangles,pixelWrites:g.pixelWrites};
 let visible=0;for(let i=0;i<frame.length;i+=4)if(frame[i]!==24||frame[i+1]!==24||frame[i+2]!==24||frame[i+3]!==255)visible++;
 if(visible===0||visible>geometry.pixelWrites)throw Error('raster bounds');
 // Bounded copy of receipt fields before asynchronous hashing; no untrusted extra fields serialized.
 const keys=['schema','manifestHash','promptHash','tokenHash','graphHash','voxelHash','meshHash','frameHash','geometry'];
 if(Object.keys(result.receipt).length!==keys.length||keys.some(k=>!Object.hasOwn(result.receipt,k)))throw Error('receipt schema');
 const supplied=Object.fromEntries(keys.map(k=>[k,k==='geometry'?geometry:result.receipt[k]]));
 if(supplied.schema!=='turing/learned-world/v1'||supplied.manifestHash!==pin||keys.slice(2,-1).some(k=>typeof supplied[k]!=='string'||!sha.test(supplied[k])))throw Error('receipt pin');
 const receipt={schema:'turing/learned-world/v1',manifestHash:pin,promptHash:await hash(input),tokenHash:await hash(tokens),graphHash:await hash(positions),voxelHash:await hash(voxels),meshHash:await hash(surface),frameHash:await digest(frame),geometry};
 if(!equal(receipt,supplied))throw Error('receipt digest');return receipt;
}
// Single-process, bounded CAS ledger. The caller owns the HMAC key and trusted head.
export function createAudit({key,pin,stream,limit=64}){
 if(typeof pin!=='string'||!sha.test(pin)||typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||!Number.isInteger(limit)||limit<1||limit>64)throw Error('audit contract');
 let head=genesis(),records=[],busy=false;const seen=new Set();
 function snapshot(){return structuredClone({head,records});}
 async function append(result,expected){
  if(busy)throw Error('audit busy');if(!expected||expected.seq!==head.seq||expected.tag!==head.tag)throw Error('stale head');busy=true;
  try{
   const receipt=await verifyOutput(result,pin),payload=enc.encode(JSON.stringify(receipt)),id=await digest(payload);
   if(seen.has(id))return {duplicate:true,head:{...head}};
   if(records.length>=limit)throw Error('audit capacity');
   const record=await seal(key,stream,head,payload),next={seq:record.seq,tag:record.tag};
   await verifyChain(key,stream,[...records,record],next,limit);records.push(record);seen.add(id);head=next;return {duplicate:false,head:{...head}};
  }finally{busy=false;}
 }
 return Object.freeze({append,snapshot});
}
