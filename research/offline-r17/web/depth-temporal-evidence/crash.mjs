import {join} from 'node:path';
import {openDurableEvidence} from './evidence.mjs';
import {input,moduleBytes,moduleHash,key,prepareFrame,genesis} from './fixture.mjs';
const [root,stage]=process.argv.slice(2),h=genesis(),i=await input(h),p=await prepareFrame(i,h);
const s=await openDurableEvidence({dir:join(root,'cp'),evidenceDir:join(root,'evidence'),journal:{dir:join(root,'journal'),key,stream:'r55d2-synthetic',moduleBytes,moduleHash},phase:async n=>{if(n===stage){process.send(n);await new Promise(()=>setInterval(()=>{},1000));}}});
await s.append(i,h,p.evidenceDigest);
