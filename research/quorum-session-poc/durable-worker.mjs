// Test-only subprocess driver; never expose to untrusted callers.
import {readFileSync} from 'node:fs';
import {DurableQuorumGate} from './durable.mjs';
const r=JSON.parse(readFileSync(0,'utf8'));
let g;
try{
  g=DurableQuorumGate.open(r.path,r.policy,{clock:()=>r.now});
  const value=r.op==='advance'?g.installVerifiedFloor(r.expected,r.next):r.op==='execute'?g.executeBound(r.challenge,r.anchors):g.finish(r.challenge,r.anchors);
  if(r.exit_after_commit)process.exit(73);
  console.log(JSON.stringify(value));
}catch(e){console.error(e.message);process.exitCode=1;}finally{g?.close();}
