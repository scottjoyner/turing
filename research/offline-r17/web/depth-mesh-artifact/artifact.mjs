// Portable, bounded selected-mesh artifact. Integrity is not live authority.
// Consumers must retain the expected artifact digest and receipt independently.
const MAGIC='TURMESH1', MAX_HEADER=2048, MAX_FACES=32768, MAX_VERTICES=65536;
export const MAX_ARTIFACT_BYTES=12+MAX_HEADER+6*MAX_VERTICES+32*MAX_FACES;
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const sha=/^[0-9a-f]{64}$/;
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const fail=msg=>{throw Error(msg);};
function pin(x){if(typeof x!=='string'||!sha.test(x))fail('digest pin');return x;}
function token(x,max){if(!x||!Number.isInteger(x.seq)||x.seq<1||x.seq>max)fail('receipt token');return {seq:x.seq,tag:pin(x.tag)};}
function vec(x){if(!Array.isArray(x)||x.length!==3||!x.every(v=>Number.isInteger(v)&&v>=-2176&&v<=2176))fail('region');return [...x];}
function receipt(x){const min=vec(x.min),max=vec(x.max);if(min.some((v,i)=>v>=max[i]))fail('region');
 if(typeof x.cell!=='number'||!Number.isFinite(x.cell)||x.cell<.125||x.cell>4)fail('cell');
 return {selection:token(x.selection,32),frame:token(x.frame,16),catalog:token(x.catalog,1),stateHash:pin(x.stateHash),objectDigest:pin(x.objectDigest),min,max,cell:x.cell};}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const corners=[[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]];
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0]||a[3]-b[3];
function topology(r,vertices,triangles,faces){
 if(!(vertices instanceof Int16Array)||!(triangles instanceof Uint32Array)||!(faces instanceof Int16Array)||vertices.length%3||faces.length%4||faces.length/4>MAX_FACES||vertices.length/3>MAX_VERTICES||triangles.length!==faces.length/4*6)fail('geometry shape');
 const ids=new Map();let previous;
 for(let i=0;i<faces.length/4;i++){
  const f=Array.from(faces.subarray(i*4,i*4+4)),[x,y,z,d]=f;
  if(d<0||d>5||f.slice(0,3).some((v,j)=>v<r.min[j]||v>=r.max[j])||(previous&&order(previous,f)>=0))fail('face order or region');
  previous=f;const indices=corners[d].map(c=>{const p=[x+c[0],y+c[1],z+c[2]],k=p.join(',');let n=ids.get(k);if(n===undefined){n=ids.size;ids.set(k,n);if(p.some((v,j)=>vertices[n*3+j]!==v))fail('vertex topology');}return n;});
  const expected=[indices[0],indices[1],indices[2],indices[0],indices[2],indices[3]];
  if(expected.some((v,j)=>triangles[i*6+j]!==v))fail('triangle topology');
 }
 if(ids.size!==vertices.length/3)fail('unused vertices');
}
export async function encodeSelectedMesh(mesh,bounds){
 const r=receipt({...mesh,catalog:mesh.head,min:bounds.min,max:bounds.max});
 const {vertices,triangles,faceRows}=mesh;topology(r,vertices,triangles,faceRows);
 const h={schema:'turing/selected-mesh/v1',receipt:r,vertices:vertices.length/3,faces:faceRows.length/4};
 const hb=enc.encode(JSON.stringify(h));if(hb.length>MAX_HEADER)fail('header budget');
 const bytes=new Uint8Array(12+hb.length+vertices.byteLength+triangles.byteLength+faceRows.byteLength);
 bytes.set(enc.encode(MAGIC));const d=new DataView(bytes.buffer);d.setUint32(8,hb.length,true);bytes.set(hb,12);let p=12+hb.length;
 for(const x of vertices){d.setInt16(p,x,true);p+=2;}for(const x of triangles){d.setUint32(p,x,true);p+=4;}for(const x of faceRows){d.setInt16(p,x,true);p+=2;}
 return {bytes,digest:await hash(bytes),receipt:r};
}
export async function decodeSelectedMesh(input,{digest,receipt:expected,maxBytes=MAX_ARTIFACT_BYTES}={}){
 pin(digest);const r=receipt(expected);
 if(!Number.isInteger(maxBytes)||maxBytes<12||maxBytes>MAX_ARTIFACT_BYTES||!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length<12||input.length>maxBytes)fail('artifact budget');
 const bytes=new Uint8Array(input); // immutable snapshot across await
 if(await hash(bytes)!==digest)fail('artifact digest');
 if(dec.decode(bytes.subarray(0,8))!==MAGIC)fail('artifact magic');
 const d=new DataView(bytes.buffer),n=d.getUint32(8,true);
 if(n<1||n>MAX_HEADER||12+n>bytes.length)fail('header budget');
 const raw=dec.decode(bytes.subarray(12,12+n)),h=JSON.parse(raw),got=receipt(h.receipt);
 if(!same(got,r)||h.schema!=='turing/selected-mesh/v1')fail('receipt mismatch');
 const v=h.vertices,f=h.faces;
 if(!Number.isInteger(v)||v<0||v>MAX_VERTICES||!Number.isInteger(f)||f<0||f>MAX_FACES||raw!==JSON.stringify({schema:h.schema,receipt:got,vertices:v,faces:f})||bytes.length!==12+n+6*v+32*f)fail('artifact shape');
 const vertices=new Int16Array(v*3),triangles=new Uint32Array(f*6),faceRows=new Int16Array(f*4);let p=12+n;
 for(let i=0;i<vertices.length;i++,p+=2)vertices[i]=d.getInt16(p,true);
 for(let i=0;i<triangles.length;i++,p+=4)triangles[i]=d.getUint32(p,true);
 for(let i=0;i<faceRows.length;i++,p+=2)faceRows[i]=d.getInt16(p,true);
 topology(r,vertices,triangles,faceRows);
 return {receipt:r,vertices,triangles,faceRows};
}

