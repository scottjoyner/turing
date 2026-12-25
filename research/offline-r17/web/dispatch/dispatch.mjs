import {Worker} from 'node:worker_threads';
import {reserve} from '../epoch/authority.mjs';
// Single-host, single-flight authority. No claim of remote authentication or durable results.
export class Dispatcher {
 #epoch; #busy=false; #closed=false;
 static async start(dir,minimum=0){return new Dispatcher(await reserve(dir,minimum));}
 constructor(epoch){if(!Number.isSafeInteger(epoch)||epoch<1)throw Error('invalid epoch');this.#epoch=epoch;}
 get epoch(){return this.#epoch;}
 close(){this.#closed=true;}
 async execute(request,timeout=5000){
  if(this.#closed||this.#busy||request?.epoch!==this.#epoch)throw Error('admission denied');
  const {a,b,r,k,c}=request;
  if(![r,k,c].every(n=>Number.isInteger(n)&&n>=1&&n<=16)||!Array.isArray(a)||!Array.isArray(b)||a.length!==r*k||b.length!==k*c||![...a,...b].every(Number.isFinite)||!Number.isInteger(timeout)||timeout<1||timeout>30000)throw Error('invalid request');
  this.#busy=true;let worker,timer;
  try{worker=new Worker(new URL('./worker.mjs',import.meta.url));
   const result=await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeout);worker.once('error',reject);worker.once('exit',()=>reject(Error('worker exited')));worker.once('message',m=>m.error?reject(Error(m.error)):resolve(m.output));worker.postMessage({a,b,r,k,c});});
   if(this.#closed)throw Error('authority closed');
   return {epoch:this.#epoch,output:result};
  }finally{clearTimeout(timer);try{if(worker)await worker.terminate();}finally{this.#busy=false;}}
 }
}
