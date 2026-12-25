// Disposable local qualification worker; input contains synthetic test keys only.
import {readFileSync} from 'node:fs';
import {createPrivateKey} from 'node:crypto';
import {RecoveryReceiver} from './receiver.mjs';
const r=JSON.parse(readFileSync(0,'utf8'));let receiver,calls=0;
try{
  const trust={...r.trust,recipientPrivateKey:createPrivateKey(r.trust.recipientPrivateKey)};
  receiver=RecoveryReceiver.open(r.file,trust,{clock:()=>r.now,readCurrent:()=>{if(++calls===2&&r.crash_after_claim)process.exit(77);return trust.expectedCheckpoint;}});
  const result=await receiver.restore(r.dest,r.challenge,[Buffer.from(r.frame,'base64')]);
  if(r.exit_after_restore)process.exit(78);
  console.log(JSON.stringify(result));
}catch(e){console.error(e.message);process.exitCode=1;}finally{receiver?.close();}
