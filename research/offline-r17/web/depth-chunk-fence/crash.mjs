import {join} from 'node:path';
import {cfg} from './fixture.mjs';
import {openFencedChunkAnchor} from './fence.mjs';
const [root,stage,h,t]=process.argv.slice(2),head=JSON.parse(h),token=JSON.parse(t);
const j=await openFencedChunkAnchor({...cfg(root),minimumHead:head,minimumGeneration:token,phase:async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}}});
await j.handoff(join(root,'copy'),head);
