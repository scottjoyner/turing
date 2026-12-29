import {join} from 'node:path';
import {openSelectionAuthority} from './authority.mjs';
import {input,moduleBytes,moduleHash,key,genesis} from './fixture.mjs';
const [root,stage]=process.argv.slice(2),ak=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(156),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']),h=genesis();
const a=await openSelectionAuthority({dir:join(root,'cp'),evidenceDir:join(root,'evidence'),journal:{dir:join(root,'journal'),key,stream:'r55d2b-journal',moduleBytes,moduleHash},authority:{dir:join(root,'authority'),key:ak,stream:'r55d2b-selection'},minimumReceipt:h,phase:async n=>{if(n===stage){process.send(n);await new Promise(()=>setInterval(()=>{},1000));}}});
const f=await input(h),s=await a.stage(f,h),v=await a.select(f,h,h,s.objectDigest);await a.finish(h,v.receipt,s.objectDigest);
