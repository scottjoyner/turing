import {createJournal} from './journal.mjs';
import {args,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
const [dir,stage,seq,tag]=process.argv.slice(2);
const journal=await createJournal({...args(dir),phase:async p=>{if(p===stage){process.send(p);await new Promise(()=>{setInterval(()=>{},1000);});}}});
const b=frame(Number(seq)+1,1);await journal.append(b,await digest(b),{seq:Number(seq),tag});
