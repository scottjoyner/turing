import {open,opendir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {parse} from '../depth-ingest/format.mjs';
import {verifyChain} from '../poc009/chain.mjs';
const SHA=/^[a-f0-9]{64}$/,MAX=24576,LIMIT=16;
const digest=b=>createHash('sha256').update(b).digest('hex'),hash=v=>digest(JSON.stringify(v));
const name=i=>'frame-'+String(i).padStart(2,'0')+'.json';
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0],key=p=>p.join(','),point=k=>k.split(',').map(Number);
const inside=(p,min,max)=>p.length===3&&p.every(v=>Number.isInteger(v)&&v>=min&&v<max);
async function inventory(dir,budget){const out=[];const d=await opendir(dir);for await(const e of d){if(out.length>=budget)throw Error('inventory budget');out.push([e.name,e.isFile()]);}return out.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);}
async function read(dir,n){const f=await open(join(dir,n),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('file budget');const b=Buffer.alloc(MAX+1);let k=0;while(k<b.length){const r=await f.read(b,k,b.length-k,null);if(!r.bytesRead)break;k+=r.bytesRead;}if(k!==s.size||k>MAX)throw Error('file budget');return b.subarray(0,k);}finally{await f.close();}}
function canonical(b){const raw=b.toString('utf8'),v=JSON.parse(raw);if(!Buffer.from(raw).equals(b)||JSON.stringify(v)!==raw)throw Error('noncanonical JSON');return v;}
function geometry(voxels,accepted){
 const map=new Map(voxels.map(v=>[key(v.slice(0,3)),v[3]])),groups=new Map(),links=new Map(),faces=[],levels=Array.from({length:6},()=>new Map());
 for(const [x,y,z] of voxels){const p=[x,y,z],c=p.map(v=>Math.floor(v/8)),ck=key(c);groups.set(ck,(groups.get(ck)||0)+1);
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){const q=[...p];q[axis]+=sign;if(!map.has(key(q)))faces.push([...p,axis*2+(sign===1?1:0)]);else{const other=q.map(v=>Math.floor(v/8));if(order(c,other)<0)links.set(ck+'|'+key(other),[c,other]);}}
  for(let l=0;l<6;l++){const k=key(p.map(v=>Math.floor(v/2**l))),m=levels[l];m.set(k,(m.get(k)||0)+1);}
 }
 const rows=m=>[...m].map(([k,n])=>[...point(k),n]).sort(order);
 return {accepted:[...accepted],voxels,faces,chunks:rows(groups),edges:[...links.values()].sort((a,b)=>order(a[0],b[0])||order(a[1],b[1])),coarse:levels.map(rows)};
}
// Read-only authenticated reconstruction. Trusts the previously admitted writer's
// geometry, not an independent projection proof. Exclusive offline maintenance required.
export async function recoverCheckpoint({dir,key:secret,stream,moduleHash,maxChunks=64,expectedHead,maxEntries=4096}){
 if(typeof dir!=='string'||!dir||typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||typeof moduleHash!=='string'||!SHA.test(moduleHash)||!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>64||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>4096)throw Error('checkpoint contract');
 const h=expectedHead;if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('trusted head');const trusted={seq:h.seq,tag:h.tag};dir=resolve(dir);
 const stat=await lstat(dir);if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error('private directory');
 const before=await inventory(dir,maxEntries),files=before.filter(e=>e[0].startsWith('frame-'));
 if(files.length!==trusted.seq||files.some((e,i)=>e[0]!==name(i+1)||!e[1]))throw Error('journal length or sequence');
 const entries=[];for(const [n] of files){const a=canonical(await read(dir,n));if(!a||!a.record||typeof a.frame!=='string'||a.frame.length>21976||JSON.stringify(a)!==JSON.stringify({record:{seq:a.record.seq,prev:a.record.prev,payload:a.record.payload,tag:a.record.tag},frame:a.frame}))throw Error('record format');const b=Buffer.from(a.frame,'base64');if(b.toString('base64')!==a.frame||b.length<100||b.length>16480)throw Error('frame bytes');entries.push({record:a.record,bytes:b});}
 await verifyChain(secret,stream,entries.map(e=>e.record),trusted,LIMIT);
 const objects=new Map();let objectBytes=0,references=0,frameSamples=0,previous=new Map(),cell=null,total=0,indexHash=null,result=geometry([],[]),worldHead={seq:0,tag:hash(['turing/depth-chunks/v1',moduleHash,maxChunks])};const accepted=[];
 async function object(id,type){if(typeof id!=='string'||!SHA.test(id))throw Error('object ID');references++;if(objects.has(id)){const o=objects.get(id);if(o.type!==type)throw Error('object type');return o.value;}if(objects.size>=LIMIT*(maxChunks+1))throw Error('object budget');const b=await read(dir,'obj-'+id);if(digest(b)!==id)throw Error('object digest');const value=canonical(b);objects.set(id,{type,value});objectBytes+=b.length;return value;}
 for(const [i,e] of entries.entries()){
  const f=parse(e.bytes),seq=i+1,frameHash=digest(e.bytes);if(f.seq!==seq||cell!==null&&f.cell!==cell)throw Error('frame binding');cell=f.cell;frameSamples+=f.depth.length;
  const p=JSON.parse(Buffer.from(e.record.payload,'hex').toString('utf8'));if(!Array.isArray(p)||p.length!==7||p[0]!=='turing/depth-chunk-journal/v1'||p[1]!==moduleHash||p[2]!==maxChunks||p[3]!==frameHash||p[4]!==seq||typeof p[5]!=='string'||!SHA.test(p[5]))throw Error('manifest binding');
  indexHash=p[6];const idx=await object(indexHash,'index');if(!Array.isArray(idx)||idx.length!==2||idx[0]!=='turing/chunk-index/v1'||!Array.isArray(idx[1])||idx[1].length>maxChunks)throw Error('index format');
  const voxels=[];let prior=null;for(const row of idx[1]){if(!Array.isArray(row)||row.length!==4||!inside(row.slice(0,3),-16,16)||prior&&order(prior,row)>=0)throw Error('index coordinate');prior=row;
   const c=await object(row[3],'chunk');if(!Array.isArray(c)||c.length!==3||c[0]!=='turing/chunk/v1'||JSON.stringify(c[1])!==JSON.stringify(row.slice(0,3))||!Array.isArray(c[2])||c[2].length<1||c[2].length>512)throw Error('chunk format');
   let prev=null;for(const v of c[2]){if(!Array.isArray(v)||v.length!==4||!inside(v.slice(0,3),-128,128)||!v.slice(0,3).every((x,k)=>Math.floor(x/8)===c[1][k])||!Number.isInteger(v[3])||v[3]<1||v[3]>65536||prev&&order(prev,v)>=0)throw Error('voxel format');prev=v;voxels.push(v);}
  }
  voxels.sort(order);const next=new Map(voxels.map(v=>[key(v.slice(0,3)),v[3]]));for(const [k,n] of previous)if((next.get(k)||0)<n)throw Error('nonmonotonic occupancy');
  const sum=voxels.reduce((s,v)=>s+v[3],0),delta=sum-total;if(delta<0||delta>f.depth.filter(d=>d>0).length)throw Error('observation conservation');accepted.push(delta);total=sum;previous=next;
  result=geometry(voxels,accepted);worldHead={seq,tag:hash(['turing/depth-chunks-append/v1',moduleHash,worldHead.tag,frameHash,hash(result)])};if(worldHead.tag!==p[5]||JSON.stringify(p)!==JSON.stringify(['turing/depth-chunk-journal/v1',moduleHash,maxChunks,frameHash,seq,worldHead.tag,indexHash]))throw Error('world binding');
 }
 if(JSON.stringify(before)!==JSON.stringify(await inventory(dir,maxEntries)))throw Error('inventory changed');
 const after=await lstat(dir);if(after.dev!==stat.dev||after.ino!==stat.ino||!after.isDirectory()||(after.mode&0o077)!==0)throw Error('directory changed');
 return {head:trusted,pending:false,snapshot:{head:worldHead,result},indexHash,metrics:{frames:entries.length,frameSamples,projectedSamples:0,uniqueObjects:objects.size,objectReferences:references,objectBytes}};
}
