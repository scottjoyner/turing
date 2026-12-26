import {openLifecycleGate} from './gate.mjs';
const [dir,journalDir,checkpointDir]=process.argv.slice(2);
const g=await openLifecycleGate({dir,journalDir,checkpointDir});
await g.run(async()=>{process.send('locked');await new Promise(()=>setInterval(()=>{},1000));});
