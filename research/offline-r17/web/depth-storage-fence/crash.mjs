import {openFence} from './fence.mjs';
const [dir,tag]=process.argv.slice(2),minimum={generation:0,tag};
const f=await openFence({dir,stream:'test',key:new Uint8Array(32).fill(46),minimum});
await f.run(minimum,async()=>{process.send('locked');await new Promise(()=>setInterval(()=>{},1000));});
