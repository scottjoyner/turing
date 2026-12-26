import {open,opendir,lstat,realpath,mkdir,rmdir,link,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
const HEX=/^[0-9a-f]{64}$/,LIMIT=64,MAX=4096,ZERO='0'.repeat(64);
const name=n=>'generation-'+String(n).padStart(2,'0')+'.json';
const same=(a,b)=>a.generation===b.generation&&a.tag===b.tag;
const inside=(a,b)=>{const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));};
function token(v){if(!v||!Number.isInteger(v.generation)||v.generation<0||v.generation>=LIMIT||typeof v.tag!=='string'||!HEX.test(v.tag))throw Error('generation token');return {generation:v.generation,tag:v.tag};}
async function identity(p){if(typeof p!=='string'||!p)throw Error('directory');const s=await lstat(p,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');const path=await realpath(p);if(Buffer.byteLength(path)>1024)throw Error('path budget');return {path,dev:String(s.dev),ino:String(s.ino)};}
const identical=(a,b)=>a.path===b.path&&a.dev===b.dev&&a.ino===b.ino;
async function sync(p){const f=await open(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function read(p){const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('receipt size');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('receipt size');const raw=b.subarray(0,n).toString('utf8'),v=JSON.parse(raw);if(!Buffer.from(raw).equals(b.subarray(0,n))||JSON.stringify(v)!==raw)throw Error('receipt encoding');return v;}finally{await f.close();}}
// All participating operations must use this same coordinator. An abandoned lock
// deliberately fails closed; never expire a lock or infer owner death from age.
export async function openFence({dir,stream,key,minimum,initializeDirectory}){
 if(typeof stream!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(stream)||!(key instanceof Uint8Array)||!(key.buffer instanceof ArrayBuffer)||key.length!==32)throw Error('fence configuration');
 const secret=Buffer.from(key),initial=initializeDirectory!==undefined;
 let floor=initial?null:token(minimum);if(initial&&minimum!==undefined)throw Error('initialization minimum');
 const root=await identity(dir),lock=join(root.path,'.writer-lock');
 const sign=p=>createHmac('sha256',secret).update(JSON.stringify(['turing/storage-generation/v1',stream,p])).digest('hex');
 async function checkRoot(){if(!identical(root,await identity(root.path)))throw Error('coordinator replaced');}
 async function exclusive(fn){await checkRoot();try{await mkdir(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('writer fence busy or abandoned');throw e;}try{await sync(root.path);await checkRoot();return await fn();}finally{await rmdir(lock);await sync(root.path);}}
 async function inventory(){const ns=[];let n=0;for await(const e of await opendir(root.path)){if(++n>256)throw Error('fence inventory budget');if(e.name.startsWith('generation-')){if(!e.isFile())throw Error('receipt type');ns.push(e.name);}}return ns.sort();}
 async function load(){const ns=await inventory();if(!ns.length||ns.length>LIMIT||ns.some((n,i)=>n!==name(i)))throw Error('generation history');let prev=ZERO,last,match=false;for(let i=0;i<ns.length;i++){const r=await read(join(root.path,ns[i])),p=r?.payload;if(!Array.isArray(p)||p.length!==5||p[0]!==i||p[1]!==prev||typeof p[2]!=='string'||!isAbsolute(p[2])||Buffer.byteLength(p[2])>1024||typeof p[3]!=='string'||!/^\d+$/.test(p[3])||typeof p[4]!=='string'||!/^\d+$/.test(p[4])||typeof r.tag!=='string'||!HEX.test(r.tag)||JSON.stringify(r)!==JSON.stringify({payload:p,tag:r.tag}))throw Error('receipt format');if(!timingSafeEqual(Buffer.from(sign(p),'hex'),Buffer.from(r.tag,'hex')))throw Error('receipt authentication');last={generation:i,tag:r.tag,path:p[2],dev:p[3],ino:p[4]};if(floor&&same(last,floor))match=true;prev=r.tag;}
  if(floor&&!match)throw Error('generation below trusted minimum');await sync(root.path);floor=token(last);return last;}
 async function publish(n,prev,d){const p=[n,prev,d.path,d.dev,d.ino],tag=sign(p),raw=JSON.stringify({payload:p,tag});if(Buffer.byteLength(raw)>MAX)throw Error('receipt budget');const tmp=join(root.path,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}await link(tmp,join(root.path,name(n)));await sync(root.path);floor={generation:n,tag};return {...floor};}finally{if(made)await unlink(tmp);}}
 async function storage(p){const d=await identity(p);if(inside(root.path,d.path)||inside(d.path,root.path)||(d.dev===root.dev&&d.ino===root.ino))throw Error('separate storage required');return d;}
 async function validate(expected){const t=token(expected),r=await load();if(!same(t,r))throw Error('stale storage generation');if(!identical(r,await storage(r.path)))throw Error('storage replaced');return r;}
 await exclusive(async()=>{if(initial){if((await inventory()).length)throw Error('already initialized');await publish(0,ZERO,await storage(initializeDirectory));}else{const r=await load();if(!identical(r,await storage(r.path)))throw Error('storage replaced');}});
 async function current(){return exclusive(async()=>{const r=await load();if(!identical(r,await storage(r.path)))throw Error('storage replaced');return {...token(r),directory:r.path};});}
 async function run(expected,operation){const t=token(expected);if(typeof operation!=='function')throw Error('operation');return exclusive(async()=>{const r=await validate(t);return await operation(r.path);});}
 async function handoff(expected,destination,verify){const t=token(expected);if(typeof verify!=='function')throw Error('verification required');return exclusive(async()=>{const r=await validate(t);if(r.generation+1>=LIMIT)throw Error('generation capacity');const d=await storage(destination);if(inside(r.path,d.path)||inside(d.path,r.path)||(r.dev===d.dev&&r.ino===d.ino))throw Error('distinct destination required');if(await verify(r.path,d.path)!==true)throw Error('handoff verification refused');await checkRoot();if(!identical(r,await storage(r.path))||!identical(d,await storage(d.path)))throw Error('storage replaced');return publish(r.generation+1,r.tag,d);});}
 return Object.freeze({current,run,handoff,minimum:()=>({...floor})});
}
