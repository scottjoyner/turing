// One active request, one worker per client; deadline closes the entire worker.
export async function createWorkerSession(manifestHash,{timeout=5000}={}){
 if(!Number.isInteger(timeout)||timeout<1||timeout>30000)throw Error('timeout budget');
 const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
 let closed=false,pending=null,seq=0;
 function close(reason='worker closed'){
  if(closed)return;closed=true;worker.terminate();
  if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error(reason));}
 }
 worker.onmessage=({data:m})=>{
  if(!pending||m?.id!==pending.id||typeof m.ok!=='boolean'){close('worker protocol');return;}
  const p=pending;pending=null;clearTimeout(p.timer);
  if(m.ok)p.resolve(m.result);else p.reject(Error(m.error));
 };
 worker.onerror=()=>close('worker error');worker.onmessageerror=()=>close('worker message error');
 function call(op,body){
  if(closed)return Promise.reject(Error('worker closed'));
  if(pending)return Promise.reject(Error('worker busy'));
  return new Promise((resolve,reject)=>{
   const id=++seq,timer=setTimeout(()=>close('worker deadline'),timeout);pending={id,timer,resolve,reject};
   try{worker.postMessage({id,op,...body});}catch(e){close('worker send error');}
  });
 }
 try{const r=await call('open',{manifestHash});if(r?.manifestHash!==manifestHash)throw Error('manifest reply');}
 catch(e){close();throw e;}
 function generate(prompt,count){
  if(typeof prompt!=='string'||prompt.length>4096||!Number.isInteger(count)||count<1||count>32)return Promise.reject(Error('request budget'));
  return call('generate',{prompt,count});
 }
 return Object.freeze({generate,close,manifestHash});
}
