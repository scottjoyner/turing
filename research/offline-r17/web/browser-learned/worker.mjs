import {openBundle} from './bundle.mjs';
let session=null,loading=false;
self.onmessage=async({data:q})=>{
 const id=q?.id;
 try{
  if(!Number.isSafeInteger(id)||id<1)throw Error('request id');
  if(q.op==='open'){
   if(loading||session)throw Error('worker already initialized');loading=true;
   try{session=await openBundle(q.manifestHash);}finally{loading=false;}
   self.postMessage({id,ok:true,result:{manifestHash:session.manifestHash}});
  }else if(q.op==='generate'){
   if(!session||loading)throw Error('worker not ready');
   self.postMessage({id,ok:true,result:session.generate(q.prompt,q.count)});
  }else throw Error('operation');
 }catch(e){self.postMessage({id,ok:false,error:String(e.message).slice(0,256)});}
};
