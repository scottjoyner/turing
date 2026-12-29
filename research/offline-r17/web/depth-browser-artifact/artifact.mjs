// Portable mesh artifact: trusted receipt pin + exact current selection/frame/catalog tuple.
// The trusted digest must come from the admitted authority consumer, not from a fetched candidate.
const MAGIC='TURMSH01',HEADER=24,MAX_VERTICES=65536,MAX_TRIANGLES=65536,MAX=HEADER+MAX_VERTICES*6+MAX_TRIANGLES*12;
const enc=new TextEncoder(),SHA=/^[a-f0-9]{64}$/;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function pin(v){if(typeof v!=='string'||!SHA.test(v))throw Error('digest');return v;}
function token(v,max){if(!v||!Number.isInteger(v.seq)||v.seq<1||v.seq>max)throw Error('head');return {seq:v.seq,tag:pin(v.tag)};}
function identity(v){
 const f=token(v.frame,16),s=token(v.selection,32),c=token(v.catalog??v.head,1);
 if(s.seq!==2*f.seq)throw Error('completed selection required');
 return {selection:s,frame:f,catalog:c,stateHash:pin(v.stateHash),objectDigest:pin(v.objectDigest)};
}
function bytes(b,max){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<1||b.length>max)throw Error('byte budget');return new Uint8Array(b);}
export async function sha(b){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');}
function bounds(n,t,cell){if(!Number.isInteger(n)||n<0||n>MAX_VERTICES||!Number.isInteger(t)||t<0||t>MAX_TRIANGLES||(n===0)!==(t===0)||!Number.isFinite(cell)||cell<.125||cell>4||Math.fround(cell)!==cell)throw Error('mesh shape');}
function coordinates(v){for(const x of v)if(x< -2176||x>2176)throw Error('vertex bounds');}
function indices(i,n){for(let k=0;k<i.length;k+=3){const a=i[k],b=i[k+1],c=i[k+2];if(a>=n||b>=n||c>=n||a===b||b===c||a===c)throw Error('triangle index');}}
export async function packGeometry(mesh){
 const id=identity(mesh),v=mesh.vertices,i=mesh.triangles;
 if(!(v instanceof Int16Array)||!(i instanceof Uint32Array)||!(v.buffer instanceof ArrayBuffer)||!(i.buffer instanceof ArrayBuffer)||v.length%3||i.length%3)throw Error('typed geometry');
 const n=v.length/3,t=i.length/3,cell=mesh.cell;bounds(n,t,cell);coordinates(v);indices(i,n);
 const b=new Uint8Array(HEADER+v.length*2+i.length*4),d=new DataView(b.buffer);
 b.set(enc.encode(MAGIC));d.setUint32(8,n,true);d.setUint32(12,t,true);d.setFloat32(16,cell,true);
 for(let k=0;k<v.length;k++)d.setInt16(HEADER+k*2,v[k],true);
 for(let k=0;k<i.length;k++)d.setUint32(HEADER+v.length*2+k*4,i[k],true);
 const receipt=enc.encode(JSON.stringify({version:'turing/mesh-artifact/v1',...id,payloadSha256:await sha(b),payloadBytes:b.length,vertices:n,triangles:t,cell}));
 return {payload:b,receipt,receiptDigest:await sha(receipt)};
}
export async function parseGeometry(payload,receipt,receiptPin,expected){
 const b=bytes(payload,MAX),r=bytes(receipt,4096),id=identity(expected),p=pin(receiptPin);
 if(await sha(r)!==p)throw Error('receipt digest');
 const raw=new TextDecoder('utf-8',{fatal:true}).decode(r),m=JSON.parse(raw);
 if(!same(identity(m),id))throw Error('stale or unrelated geometry');
 const canonical={version:'turing/mesh-artifact/v1',...id,payloadSha256:pin(m.payloadSha256),payloadBytes:m.payloadBytes,vertices:m.vertices,triangles:m.triangles,cell:m.cell};
 if(JSON.stringify(canonical)!==raw)throw Error('receipt schema');
 bounds(m.vertices,m.triangles,m.cell);
 if(b.length!==m.payloadBytes||await sha(b)!==m.payloadSha256||b.length<HEADER)throw Error('payload digest or size');
 const d=new DataView(b.buffer);
 if(new TextDecoder().decode(b.subarray(0,8))!==MAGIC||d.getUint32(20,true)!==0)throw Error('mesh header');
 const n=d.getUint32(8,true),t=d.getUint32(12,true),cell=d.getFloat32(16,true);bounds(n,t,cell);
 if(n!==m.vertices||t!==m.triangles||cell!==m.cell||b.length!==HEADER+6*n+12*t)throw Error('mesh size binding');
 const vertices=new Int16Array(n*3),triangles=new Uint32Array(t*3);
 for(let k=0;k<vertices.length;k++)vertices[k]=d.getInt16(HEADER+k*2,true);
 for(let k=0;k<triangles.length;k++)triangles[k]=d.getUint32(HEADER+6*n+k*4,true);
 coordinates(vertices);indices(triangles,n);
 return {identity:id,cell,vertices,triangles,receiptDigest:p};
}
