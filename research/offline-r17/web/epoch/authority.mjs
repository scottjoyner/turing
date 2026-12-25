// Single-host durable epoch authority. Exclusive lock is required; no automatic stale lock removal.
import {open,readFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
export async function reserve(dir, minimum=0){
 if(!Number.isSafeInteger(minimum)||minimum<0) throw Error('invalid minimum');
 const lock=join(dir,'epoch.lock'), path=join(dir,'epoch'), tmp=join(dir,'epoch-'+randomUUID());
 const l=await open(lock,'wx',0o600);
 try {
  let raw; try{raw=await readFile(path,'utf8')}catch(e){if(e.code!=='ENOENT')throw e; throw Error('authority not initialized');}
  if(!/^(0|[1-9][0-9]*)\n$/.test(raw))throw Error('invalid epoch');
  const old=Number(raw); if(!Number.isSafeInteger(old)||old<minimum||old===Number.MAX_SAFE_INTEGER)throw Error('rollback or exhaustion');
  const next=old+1; const f=await open(tmp,'wx',0o600);try{await f.writeFile(next+'\n');await f.sync()}finally{await f.close()}
  await rename(tmp,path); const d=await open(dir,'r');try{await d.sync()}finally{await d.close()}
  return next;
 }finally{try{await unlink(tmp)}catch(e){if(e.code!=='ENOENT')throw e}finally{await l.close();await unlink(lock)}}
}
