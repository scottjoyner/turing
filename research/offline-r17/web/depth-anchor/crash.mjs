import {config,frame} from './fixture.mjs';
import {openAnchoredJournal} from './anchor.mjs';
import {digest} from '../depth-ingest/format.mjs';
const [root,stage,seq,tag]=process.argv.slice(2),cfg=config(root);
const phase=async p=>{if(p===stage){process.send(p);await new Promise(()=>setInterval(()=>{},1000));}};
const j=await openAnchoredJournal({...cfg,phase});const b=frame(Number(seq)+1);await j.append(b,await digest(b),{seq:Number(seq),tag});
