// Fixed module and operation; no caller-controlled code loading.
import {parentPort} from 'node:worker_threads';
import {readFile} from 'node:fs/promises';
const {instance:{exports:g}}=await WebAssembly.instantiate(await readFile(new URL('../graph/graph.wasm',import.meta.url)));
parentPort.on('message',m=>{try{
 const {a,b,r,k,c}=m;
 if(![r,k,c].every(n=>Number.isInteger(n)&&n>=1&&n<=16)||!Array.isArray(a)||!Array.isArray(b)||a.length!==r*k||b.length!==k*c||![...a,...b].every(Number.isFinite))throw Error('invalid tensor');
 g.reset();const x=g.input(r,k),y=g.input(k,c);
 for(const [id,v] of [[x,a],[y,b]])for(let i=0;i<v.length;i++)if(g.set(id,i,v[i])!==0)throw Error('input rejected');
 const z=g.add_node(2,x,y);if(z<0||g.run()!==0)throw Error('execution rejected');
 parentPort.postMessage({output:Array.from({length:r*c},(_,i)=>g.get(z,i))});
}catch(e){parentPort.postMessage({error:e.message});}});
