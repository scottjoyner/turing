import {open,lstat,realpath,link,unlink} from 'node:fs/promises';
import {constants as C} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const MAX=8192,DOMAIN='turing/large-lifecycle-gate/v1';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const inode=s=>[String(s.dev),String(s.ino)];
async function identity(path){if(typeof path!=='string'||!path)throw Error('directory path');const s=await lstat(path,{bigint:true});if(!s.isDirectory()||(s.mode&0o077n)!==0n)throw Error('private directory');return [await realpath(path),...inode(s)];}
function inside(a,b){const r=relative(a,b);return !r||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('../'));}
function separate(ids){for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)if(inside(ids[i][0],ids[j][0])||inside(ids[j][0],ids[i][0])||equal(ids[i].slice(1),ids[j].slice(1)))throw Error('distinct directories');}
async function sync(dir){const f=await open(dir,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{await f.sync();}finally{await f.close();}}
async function readBinding(path){const f=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX||(s.mode&0o077)!==0||s.nlink!==1)throw Error('binding file');const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size||n>MAX)throw Error('binding size');return b.subarray(0,n).toString('utf8');}finally{await f.close();}}
// Cooperative local Linux exclusion only. The protected control directory is
// trusted; this is not an authenticated generation authority or a fencing token.
export async function openLifecycleGate({dir,journalDir,checkpointDir,initialize=false}){
 if(typeof initialize!=='boolean')throw Error('initialize flag');
 const ids=await Promise.all([dir,journalDir,checkpointDir].map(identity));separate(ids);
 const root=ids[0][0],lock=join(root,'.lock'),binding=join(root,'binding.json');let pinned,busy=false;
 async function checkDirs(){for(const id of ids)if(!equal(await identity(id[0]),id))throw Error('directory identity changed');}
 async function locked(fn,create=false){
  if(busy)throw Error('lifecycle busy');busy=true;
  try{await checkDirs();const f=await open(lock,C.O_RDWR|C.O_NOFOLLOW|C.O_NONBLOCK|(create?C.O_CREAT:0),0o600);
   try{const s=await f.stat({bigint:true});if(!s.isFile()||(s.mode&0o077n)!==0n||s.nlink!==1n)throw Error('lock identity');
    const r=spawnSync('flock',['-n','-x','3'],{stdio:['ignore','ignore','pipe',f.fd],timeout:5000});if(r.error)throw r.error;if(r.status!==0)throw Error('lifecycle busy or unavailable');
    await checkDirs();const l=await lstat(lock,{bigint:true});if(!l.isFile()||!equal(inode(l),inode(s)))throw Error('lock replaced');
    return await fn(inode(s));
   }finally{await f.close();}
  }finally{busy=false;}
 }
 const record=id=>JSON.stringify([DOMAIN,...ids,id]);
 await locked(async id=>{
  const raw=record(id);if(Buffer.byteLength(raw)>MAX)throw Error('binding budget');
  if(initialize){const tmp=join(root,'.pending-'+randomUUID());let made=false;try{const f=await open(tmp,'wx',0o600);made=true;try{await f.writeFile(raw);await f.sync();}finally{await f.close();}await link(tmp,binding);await unlink(tmp);made=false;await sync(root);}finally{if(made)await unlink(tmp);}}
  if(await readBinding(binding)!==raw)throw Error('lifecycle binding mismatch');pinned=raw;
 },initialize);
 async function run(fn){if(typeof fn!=='function')throw Error('operation required');return locked(async id=>{if(record(id)!==pinned||await readBinding(binding)!==pinned)throw Error('lifecycle binding mismatch');return fn();});}
 return Object.freeze({run});
}
