import {config,frame} from './reconcile-fixture.mjs';
import {openChunkAnchor} from './anchor.mjs';
import {digest} from '../depth-ingest/format.mjs';
const [root,stage,seq,tag]=process.argv.slice(2),minimumHead={seq:Number(seq),tag};
const j=await openChunkAnchor({...config(root),minimumHead,phase:async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}}});
const b=frame(minimumHead.seq+1,8*minimumHead.seq);await j.append(b,await digest(b),minimumHead);
