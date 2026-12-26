import {open,opendir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {parse} from '../depth-ingest/format.mjs';
import {genesis,verifyChain} from '../poc009/chain.mjs';
const SHA=/^[a-f0-9]{64}$/,MAX=24576,LIMIT=16;
const hash=b=>createHash('sha256').update(b).digest('hex'),hashJSON=x=>hash(JSON.stringify(x));
const name=i=>'frame-'+String(i).padStart(2,'0')+'.json';
const order=(a,b)=>a[2]-b[2]||a[1]-b[1]||a[0]-b[0],key=p=>p.join(','),point=k=>k.split(',').map(Number);
const chunk=p=>p.map(v=>Math.floor(v/8)),dirs=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
const coord=(p,min,max)=>p.length===3&&p.every(v=>Number.isInteger(v)&&v>=min&&v<max);
async function read(dir,n){const f=await open(join(dir,n),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('file budget');const b=Buffer.alloc(MAX+1);let k=0;while(k<b.length){const r=await f.read(b,k,b.length-k,null);if(!r.bytesRead)break;k+=r.bytesRead;}if(k!==s.size||k>MAX)throw Error('file budget');return b.subarray(0,k);}finally{await f.close();}}
function decode(b){const raw=b.toString('utf8'),v=JSON.parse(raw);if(!Buffer.from(raw).equals(b)||JSON.stringify(v)!==raw)throw Error('noncanonical JSON');return v;}
async function frames(dir,maxEntries){const names=[];let n=0;for await(const e of await opendir(dir)){if(++n>maxEntries)throw Error('inventory budget');if(e.name.startsWith('frame-')){if(!e.isFile())throw Error('frame type');names.push(e.name);}}return names.sort();}
function geometry(map,accepted){
 const voxels=[...map].map(([k,n])=>[...point(k),n]).sort(order),chunks=new Map(),faces=[],edges=new Set(),levels=Array.from({length:6},()=>new Map());
 for(const [x,y,z] of voxels){const p=[x,y,z],c=chunk(p),ck=key(c);chunks.set(ck,(chunks.get(ck)||0)+1);for(let l=0;l<6;l++){const k=key(p.map(v=>Math.floor(v/(2**l)))),m=levels[l];m.set(k,(m.get(k)||0)+1);}for(let d=0;d<6;d++){const q=p.map((v,i)=>v+dirs[d][i]);if(!map.has(key(q)))faces.push([...p,d]);else{const other=chunk(q);if(order(c,other)<0)edges.add(JSON.stringify([c,other]));}}}
 const rows=m=>[...m].map(([k,n])=>[...point(k),n]).sort(order);
 return {accepted:[...accepted],voxels,faces,chunks:rows(chunks),edges:[...edges].map(JSON.parse).sort((a,b)=>order(a[0],b[0])||order(a[1],b[1])),coarse:levels.map(rows)};
}
// Read-only recovery from authenticated R39 objects. This verifies committed state
// hashes, not the original sensor-to-voxel computation. Use R39 replay to audit it.
// Quiescent private local directory and externally retained exact head required.
export async function recoverCheckpoint({dir,key:secret,stream,moduleHash,maxChunks=64,expectedHead,maxEntries=4096,expectedCell}){
 if(typeof dir!=='string'||!dir||typeof stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(stream)||typeof moduleHash!=='string'||!SHA.test(moduleHash)||!Number.isInteger(maxChunks)||maxChunks<1||maxChunks>64||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>4096)throw Error('checkpoint contract');
 if(expectedCell!==undefined&&(!Number.isFinite(expectedCell)||expectedCell<.125||expectedCell>4||Math.fround(expectedCell)!==expectedCell))throw Error('expected cell');
 const h=expectedHead;if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('trusted head');const trusted={seq:h.seq,tag:h.tag};
 const stat=await lstat(dir);if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error('private directory');
 const names=await frames(dir,maxEntries);if(names.length!==trusted.seq||names.some((n,i)=>n!==name(i+1)))throw Error('journal length or sequence');
 const entries=[];for(const n of names){const a=decode(await read(dir,n));if(!a||!a.record||typeof a.frame!=='string'||a.frame.length>21976)throw Error('frame format');const b=Buffer.from(a.frame,'base64');if(b.length<100||b.length>16480||b.toString('base64')!==a.frame||JSON.stringify({record:a.record,frame:a.frame})!==JSON.stringify(a))throw Error('frame format');entries.push({record:a.record,frame:b});}
 await verifyChain(secret,stream,entries.map(e=>e.record),trusted,LIMIT);
 const cache=new Map();async function object(id){if(typeof id!=='string'||!SHA.test(id))throw Error('object address');if(cache.has(id))return cache.get(id);const b=await read(dir,'obj-'+id);if(hash(b)!==id)throw Error('object digest');const v=decode(b);cache.set(id,v);return v;}
 let map=new Map(),total=0,cell=null,worldHead={seq:0,tag:hashJSON(['turing/depth-chunks/v1',moduleHash,maxChunks])},indexHash=null;const accepted=[];let result=geometry(map,accepted);
 for(const [i,{record,frame}] of entries.entries()){
  const f=parse(new Uint8Array(frame)),frameHash=hash(frame),p=JSON.parse(Buffer.from(record.payload,'hex').toString('utf8'));
  if(f.seq!==i+1||cell!==null&&cell!==f.cell)throw Error('frame sequence or cell');cell=f.cell;if(expectedCell!==undefined&&cell!==expectedCell)throw Error('partition cell mismatch');
  if(!Array.isArray(p)||p.length!==7||p[0]!=='turing/depth-chunk-journal/v1'||p[1]!==moduleHash||p[2]!==maxChunks||p[3]!==frameHash||p[4]!==f.seq||typeof p[5]!=='string'||!SHA.test(p[5]))throw Error('manifest binding');
  const idx=await object(p[6]);if(!Array.isArray(idx)||idx.length!==2||idx[0]!=='turing/chunk-index/v1'||!Array.isArray(idx[1])||idx[1].length>maxChunks)throw Error('index format');
  const next=new Map();let prior=null,sum=0;
  for(const item of idx[1]){if(!Array.isArray(item)||item.length!==4||!coord(item.slice(0,3),-16,16)||prior&&order(prior,item)>=0)throw Error('index coordinate');prior=item;
   const c=await object(item[3]);if(!Array.isArray(c)||c.length!==3||c[0]!=='turing/chunk/v1'||JSON.stringify(c[1])!==JSON.stringify(item.slice(0,3))||!Array.isArray(c[2])||c[2].length<1||c[2].length>512)throw Error('chunk format');let prev=null;
   for(const v of c[2]){if(!Array.isArray(v)||v.length!==4||!coord(v.slice(0,3),-128,128)||!v.slice(0,3).every((x,k)=>Math.floor(x/8)===c[1][k])||!Number.isInteger(v[3])||v[3]<1||v[3]>65536||prev&&order(prev,v)>=0)throw Error('voxel format');prev=v;next.set(key(v.slice(0,3)),v[3]);sum+=v[3];}
  }
  for(const [k,n] of map)if((next.get(k)||0)<n)throw Error('observation regression');
  const delta=sum-total;if(delta<0||delta>f.depth.filter(v=>v>0).length)throw Error('observation budget');accepted.push(delta);result=geometry(next,accepted);
  const tag=hashJSON(['turing/depth-chunks-append/v1',moduleHash,worldHead.tag,frameHash,hashJSON(result)]);if(tag!==p[5])throw Error('world state hash');worldHead={seq:f.seq,tag};map=next;total=sum;indexHash=p[6];
 }
 if(JSON.stringify(await frames(dir,maxEntries))!==JSON.stringify(names))throw Error('journal changed');
 return {head:trusted,pending:false,snapshot:{head:worldHead,result},indexHash,metrics:{projectedSamples:0,verifiedStates:entries.length,uniqueObjects:cache.size}};
}
