import {openCheckpointChunkAnchor} from './anchor.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
const [root,stage,seq,tag]=process.argv.slice(2),h={seq:Number(seq),tag},cfg=config(root);
const phase=prefix=>async p=>{if(prefix+p===stage){process.send(stage);await new Promise(()=>setInterval(()=>{},1000));}};
const j=await openCheckpointChunkAnchor({...cfg,journal:{...cfg.journal,phase:phase('journal:')},minimumHead:h,phase:phase('anchor:')});
const b=frame(h.seq+1,h.seq*8);await j.append(b,await digest(b),h);
