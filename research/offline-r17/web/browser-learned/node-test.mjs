import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Worker as Thread} from 'node:worker_threads';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createWorkerSession} from './client.mjs';
import {readBounded} from './bundle.mjs';
const oracle=JSON.parse(await readFile(new URL('./oracle.json',import.meta.url),'utf8'));
const paths=new Set(['/learned/manifest.json','/tokenizer/tokenizer.wasm','/learned/vocabulary.bin','/transformer-adaptive/model.wasm','/learned/checkpoint.bin']);
let mutate=false;
const server=createServer(async(req,res)=>{
 if(req.url==='/oversize'){res.write('a'.repeat(32));res.end('b'.repeat(32));return;}
 if(req.url==='/redirect'){res.writeHead(302,{location:'/learned/manifest.json'});res.end();return;}
 if(!paths.has(req.url)){res.writeHead(404);res.end();return;}
 const b=await readFile(new URL('..'+req.url,import.meta.url));if(mutate&&req.url.endsWith('checkpoint.bin'))b[32]^=1;res.end(b);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port+'/';
// Do not change the production client: adapt the browser Worker API for this Node test.
globalThis.Worker=class{
 constructor(url,options){assert.equal(url.href,new URL('./worker.mjs',import.meta.url).href);assert.equal(options.type,'module');this.thread=new Thread(new URL('./node-worker.mjs',import.meta.url),{workerData:{origin}});this.thread.on('message',data=>this.onmessage?.({data}));this.thread.on('error',e=>this.onerror?.(e));this.thread.on('messageerror',e=>this.onmessageerror?.(e));}
 postMessage(m){this.thread.postMessage(m);} terminate(){this.thread.terminate();}
};
const pin=oracle.manifestHash;
try{
 await test('all held-out trajectories through HTTP loader and actual WASM worker',async()=>{
  const s=await createWorkerSession(pin);let tokens=0,logits=0;
  try{for(const {prompt,result} of oracle.cases){const out=await s.generate(prompt,31);assert.deepEqual(out,result);tokens+=out.tokens.length;logits+=out.logits.flat().length;}
   console.log(JSON.stringify({trajectories:oracle.cases.length,tokens,logits}));
  }finally{s.close();}
 });
 await test('single flight, error recovery, independent sessions, closure and restart',async()=>{
  const s=await createWorkerSession(pin);try{
   const p=s.generate('AF',31);await assert.rejects(s.generate('KP',31),/busy/);const out=await p;
   await assert.rejects(s.generate('AZ',1),/unknown/);await assert.rejects(s.generate('AF',32),/budget/);await assert.rejects(s.generate('AF',0),/budget/);
   assert.deepEqual(await s.generate('AF',31),out);out.tokens[0]=-1;assert.equal((await s.generate('AF',31)).tokens[0],0);
   const t=await createWorkerSession(pin);try{assert.deepEqual(await t.generate('KP',31),oracle.cases.find(c=>c.prompt==='KP').result);}finally{t.close();}
   const pending=s.generate('AF',31);s.close();await assert.rejects(pending,/closed/);await assert.rejects(s.generate('AF',1),/closed/);
   const r=await createWorkerSession(pin);try{assert.deepEqual(await r.generate('AF',31),oracle.cases.find(c=>c.prompt==='AF').result);}finally{r.close();}
  }finally{s.close();}
 });
 await test('bounded fetch, redirects, HTTP errors, artifact tamper and deadline',async()=>{
  await assert.rejects(readBounded(origin+'oversize',1,40),/size/);await assert.rejects(readBounded(origin+'redirect',1,1024));await assert.rejects(readBounded(origin+'missing',1,1024),/HTTP 404/);
  await assert.rejects(createWorkerSession('0'.repeat(64)),/manifest digest/);
  mutate=true;try{await assert.rejects(createWorkerSession(pin),/checkpoint digest/);}finally{mutate=false;}
  await assert.rejects(createWorkerSession(pin,{timeout:1}),/deadline/);
 });
}finally{await new Promise(resolve=>server.close(resolve));}
