// Test-only process driver for independent checkpoint crash boundaries.
import {readFileSync} from 'node:fs';
import {DurableQuorumGate} from './durable.mjs';
import {RecoverableCheckpointWitness} from './recovery.mjs';
const r=JSON.parse(readFileSync(0,'utf8'));let g,w;
try{
  w=RecoverableCheckpointWitness.open(r.witnessPath,r.id);
  const witness={storeId:w.storeId,read:()=>w.read(),compareAndSwap:(a,b,s)=>{w.compareAndSwap(a,b,s);if(r.crash==='after_witness')process.exit(76);}};
  g=DurableQuorumGate.open(r.path,r.policy,{clock:()=>r.now,witness});
  const value=g.executeBound(r.challenge,r.anchors);
  if(r.crash==='after_local')process.exit(77);
  console.log(JSON.stringify(value));
}catch(e){console.error(e.message);process.exitCode=1;}finally{g?.close();w?.close();}
