import {openChunkAnchor} from './anchor.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
const [root,stage,seq,tag]=process.argv.slice(2),h={seq:Number(seq),tag};
const j=await openChunkAnchor({...config(root),minimumHead:h,phase:async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}}});
const b=frame(h.seq+1,8*h.seq);await j.append(b,await digest(b),h);
