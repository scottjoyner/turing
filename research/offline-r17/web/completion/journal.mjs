import {open,readFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {seal,verifyChain,genesis} from '../poc009/chain.mjs';
// Same lock as epoch reservation: publication and epoch advancement serialize.
export async function publish(dir,key,stream,trusted,request,result){
 const lock=join(dir,'epoch.lock'), path=join(dir,'completions.json'), tmp=path+'-'+randomUUID();
 const l=await open(lock,'wx',0o600);
 try{
  const raw=await readFile(join(dir,'epoch'),'utf8');
  if(!/^[1-9][0-9]*\n$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)!==request.epoch||result.epoch!==request.epoch)throw Error('stale epoch');
  if(!Array.isArray(result.output)||result.output.length!==request.r*request.c||!result.output.every(Number.isFinite))throw Error('invalid output');
  let records;try{records=JSON.parse(await readFile(path,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;records=[];}
  await verifyChain(key,stream,records,trusted,4096);if(records.length>=4096)throw Error('journal full');
  const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
  const payload=new TextEncoder().encode(JSON.stringify({epoch:request.epoch,request:hash([request.r,request.k,request.c,request.a,request.b]),output:hash(result.output)}));
  const record=await seal(key,stream,trusted,payload);records.push(record);
  const f=await open(tmp,'wx',0o600);try{await f.writeFile(JSON.stringify(records));await f.sync()}finally{await f.close()}
  await rename(tmp,path);const d=await open(dir,'r');try{await d.sync()}finally{await d.close()}
  return {seq:record.seq,tag:record.tag};
 }finally{try{await unlink(tmp)}catch(e){if(e.code!=='ENOENT')throw e}finally{await l.close();await unlink(lock)}}
}
export async function executeAndPublish(dispatcher,dir,key,stream,trusted,request){
 const snapshot=structuredClone(request);const result=await dispatcher.execute(snapshot);const head=await publish(dir,key,stream,trusted,snapshot,result);return {result,head};
}
