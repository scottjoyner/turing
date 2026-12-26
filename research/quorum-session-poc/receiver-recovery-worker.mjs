// Disposable local qualification worker. Keys in stdin are synthetic test keys.
import {readFileSync} from 'node:fs';
import {createPrivateKey} from 'node:crypto';
import {RecoverableReceiverWitness} from './receiver-recovery.mjs';
import {RecoveryReceiver} from './receiver.mjs';
const r=JSON.parse(readFileSync(0,'utf8'));let receiver,witness;
try{
  witness=RecoverableReceiverWitness.open(r.anchorPath,r.anchorId);
  const adapter={storeId:witness.storeId,read:()=>witness.read(),compareAndSwap:(a,b,s)=>{witness.compareAndSwap(a,b,s);if(r.crash_after_anchor)process.exit(79);}};
  const trust={...r.trust,recipientPrivateKey:createPrivateKey(r.trust.recipientPrivateKey)};
  receiver=RecoveryReceiver.open(r.file,trust,{clock:()=>r.now,readCurrent:()=>trust.expectedCheckpoint,receiverWitness:adapter});
  const result=await receiver.restore(r.dest,r.challenge,[Buffer.from(r.frame,'base64')]);
  if(r.exit_after_restore)process.exit(80);
  console.log(JSON.stringify(result));
}catch(e){console.error(e.message);process.exitCode=1;}finally{receiver?.close();witness?.close();}
