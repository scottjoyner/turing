// Portable bounded historical geometry artifact. Trust the external exact digest
// and receipt tuple, never the artifact's own declared identity.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),MAGIC='TURMESH1',MAX=1500000,SHA=/^[0-9a-f]{64}$/;
const pin=x=>{if(typeof x!=='string'||!SHA.test(x))throw Error('digest pin');return x;};
const token=(x,max)=>{if(!x||!Number.isInteger(x.seq)||x.seq<1||x.seq>max)throw Error('receipt token');return {seq:x.seq,tag:pin(x.tag)};};
function receipt(x){const r={selection:token(x.selection,32),frame:token(x.frame,16),catalog:token(x.catalog,1),stateHash:pin(x.stateHash),objectDigest:pin(x.objectDigest)};if(r.selection.seq!==2*r.frame.seq)throw Error('completed selection');return r;}
function bounds(x){const v=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isInteger(n)&&n>=-2176&&n<=2176);if(!v(x?.min)||!v(x?.max)||x.min.some((n,i)=>n>=x.max[i]))throw Error('bounds');return {min:[...x.min],max:[...x.max]};}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function sha(b){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');}
function sizes(h){const {vertices,faces,indices}=h;if(!Number.isInteger(vertices)||vertices<0||vertices>65536||!Number.isInteger(faces)||faces<0||faces>32768||indices!==faces*6||(!faces)!==(!vertices))throw Error('geometry counts');return vertices*6+indices*4+faces*8;}
const corners=[[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]];
// Bounds guarantee coordinates in [-2176,2176]. Base 8192 packed keys are exact
// integers below 2^53, injective over this domain; no string allocation per vertex.
const pattern=[0,1,2,0,2,3];
function geometry(h,v,t,f){
 const lo=h.bounds.min,hi=h.bounds.max,used=new Uint8Array(h.vertices),seen=new Set();
 for(let i=0;i<v.length;i+=3){
  const x=v[i],y=v[i+1],z=v[i+2];
  if(x<lo[0]||x>hi[0]||y<lo[1]||y>hi[1]||z<lo[2]||z>hi[2])throw Error('vertex bounds or duplicate');
  const key=((x+2176)*8192+y+2176)*8192+z+2176;
  if(seen.has(key))throw Error('vertex bounds or duplicate');seen.add(key);
 }
 let px=0,py=0,pz=0,pd=0,count=0;
 for(let i=0;i<f.length;i+=4){
  const x=f[i],y=f[i+1],z=f[i+2],d=f[i+3];
  if(d<0||d>5||x<lo[0]||x>=hi[0]||y<lo[1]||y>=hi[1]||z<lo[2]||z>=hi[2])throw Error('face bounds');
  if(i&&(z-pz||y-py||x-px||d-pd)<=0)throw Error('face order');px=x;py=y;pz=z;pd=d;
  const at=i/4*6,cs=corners[d];
  for(let j=0;j<6;j++){
   const n=t[at+j];if(n>=h.vertices)throw Error('index range');
   if(!used[n]){used[n]=1;count++;}
   const q=cs[pattern[j]],k=3*n;
   if(v[k]!==x+q[0]||v[k+1]!==y+q[1]||v[k+2]!==z+q[2])throw Error('triangle geometry');
  }
 }
 if(count!==h.vertices)throw Error('unused vertex');
}
export async function encodeMesh(mesh,region){
 const r=receipt({selection:mesh.selection,frame:mesh.frame,catalog:mesh.head,stateHash:mesh.stateHash,objectDigest:mesh.objectDigest}),b=bounds(region);
 const {vertices:v,triangles:t,faceRows:f}=mesh;if(!(v instanceof Int16Array)||!(t instanceof Uint32Array)||!(f instanceof Int16Array)||v.length%3||f.length%4||![v,t,f].every(x=>x.buffer instanceof ArrayBuffer))throw Error('typed geometry');
 const h={version:1,receipt:r,bounds:b,cell:mesh.cell,vertices:v.length/3,faces:f.length/4,indices:t.length};if(!Number.isFinite(h.cell)||h.cell<.125||h.cell>4||Math.fround(h.cell)!==h.cell)throw Error('cell');const n=sizes(h);geometry(h,v,t,f);
 const header=enc.encode(JSON.stringify(h)),out=new Uint8Array(12+header.length+n);if(out.length>MAX||header.length>2048)throw Error('artifact budget');out.set(enc.encode(MAGIC));const dv=new DataView(out.buffer);dv.setUint32(8,header.length,true);out.set(header,12);let at=12+header.length;for(const x of v){dv.setInt16(at,x,true);at+=2;}for(const x of t){dv.setUint32(at,x,true);at+=4;}for(const x of f){dv.setInt16(at,x,true);at+=2;}
 return {bytes:out,pin:{digest:await sha(out),receipt:r,bounds:b}};
}
export async function decodeMesh(bytes,expected){
 if(!(bytes instanceof Uint8Array)||!(bytes.buffer instanceof ArrayBuffer)||bytes.length<12||bytes.length>MAX)throw Error('artifact budget');const b=new Uint8Array(bytes),r=receipt(expected?.receipt??{}),region=bounds(expected?.bounds),hash=pin(expected?.digest);
 if(await sha(b)!==hash)throw Error('artifact digest');if(dec.decode(b.subarray(0,8))!==MAGIC)throw Error('magic');const dv=new DataView(b.buffer),n=dv.getUint32(8,true);if(n<1||n>2048||n+12>b.length)throw Error('header length');const raw=dec.decode(b.subarray(12,12+n)),x=JSON.parse(raw),h={version:1,receipt:receipt(x.receipt),bounds:bounds(x.bounds),cell:x.cell,vertices:x.vertices,faces:x.faces,indices:x.indices};
 if(!eq(h,x)||JSON.stringify(h)!==raw||!eq(h.receipt,r)||!eq(h.bounds,region)||!Number.isFinite(h.cell)||h.cell<.125||h.cell>4||Math.fround(h.cell)!==h.cell)throw Error('receipt or header mismatch');if(12+n+sizes(h)!==b.length)throw Error('artifact length');
 let at=12+n;const v=new Int16Array(h.vertices*3),t=new Uint32Array(h.indices),f=new Int16Array(h.faces*4);for(let i=0;i<v.length;i++,at+=2)v[i]=dv.getInt16(at,true);for(let i=0;i<t.length;i++,at+=4)t[i]=dv.getUint32(at,true);for(let i=0;i<f.length;i++,at+=2)f[i]=dv.getInt16(at,true);geometry(h,v,t,f);return {header:h,vertices:v,triangles:t,faceRows:f};
}
