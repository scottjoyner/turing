// Test adapter: map browser worker messaging onto Node worker_threads.
import {parentPort,workerData} from 'node:worker_threads';
const nativeFetch=globalThis.fetch;
globalThis.fetch=(url,options)=>{
 const u=new URL(url),root=new URL('../',import.meta.url);
 if(u.protocol!=='file:'||!u.href.startsWith(root.href))throw Error('test artifact path');
 return nativeFetch(new URL(u.href.slice(root.href.length),workerData.origin),options);
};
globalThis.self={postMessage:m=>parentPort.postMessage(m)};
await import('./worker.mjs');parentPort.on('message',data=>self.onmessage({data}));
