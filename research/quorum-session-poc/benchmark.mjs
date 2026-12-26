// Synthetic, locally signed benchmark. All paths independently verify receipts.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {DurableQuorumGate} from './durable.mjs';
import {anchorBytes,rootDigest} from './quorum.mjs';
import {journalSigningBytes,journalHead,issueJournal,executeJournal,verifyJournalReceipt} from './journal.mjs';
import {createReuseBackend} from './reuse.mjs';
import {summarize,workPattern,timed} from './measurement.mjs';
const dir=mkdtempSync(join(tmpdir(),'turing-bench-'));
try{
  const wasm=join(dir,'core.wasm'),src=fileURLToPath(new URL('./portable.c',import.meta.url));
  const built=spawnSync(process.env.CLANG||'clang',['-std=c11','-O2','--target=wasm32','-ffreestanding','-fno-builtin','-nostdlib','-Wl,--no-entry','-Wl,--export=reach','-Wl,--export=input_ptr','-Wl,--export=output_ptr','-Wl,--export=input_cap','-Wl,--export-memory','-Wl,--initial-memory=131072','-Wl,--max-memory=131072',src,'-o',wasm],{encoding:'utf8',timeout:30000});assert.equal(built.status,0,built.stderr);
  const bytes=readFileSync(wasm),sha=createHash('sha256').update(bytes).digest('hex'),keys=Array.from({length:5},()=>generateKeyPairSync('ed25519')),pub=k=>k.publicKey.export({format:'jwk'}).x,n=i=>i.toString(16).padStart(32,'0');
  const root={authority_id:'benchmark',public_key_base64url:pub(keys[0]),network_id:'net',tenant_id:'tenant',namespace_id:'world',registry_id:'reg',contract_id:'contract'},floor={generation:2,receipt_sha256:'a'.repeat(64),contract_ref:{registry_id:'reg',contract_id:'contract',version:1,digest_sha256:'b'.repeat(64)}},pins=keys.slice(1,4).map((k,i)=>({witness_id:'witness-'+i,public_key_base64url:pub(k)})),policy={root,floor,pins,threshold:2},signer={signer_id:'journal',public_key_base64url:pub(keys[4])};
  const events=[];for(let i=0;i<64;i++)events.push({seq:events.length+1,op:'put_node',node_id:n(i)});for(let i=0;i<64;i++)for(const d of [1,7])events.push({seq:events.length+1,op:'put_edge',from:n(i),to:n((i+d)%64)});
  const journal={schema:'turing.signed-journal-reference.v1',signer_id:signer.signer_id,signer_key:signer.public_key_base64url,root_sha256:rootDigest(root),floor,events,signature_base64url:''};journal.signature_base64url=sign(null,journalSigningBytes(journal),keys[4].privateKey).toString('base64url');const trust={policy,signer,expectedHead:journalHead(journal)};
  const votes=s=>[0,1].map(i=>{const a={schema:'turing.authority-witness.v1',witness_id:pins[i].witness_id,root_sha256:rootDigest(root),floor:s.floor,challenge:s.challenge,issued_at_ms:s.issued_at_ms,expires_at_ms:s.expires_at_ms,signature_base64url:''};a.signature_base64url=sign(null,anchorBytes(a),keys[i+1].privateKey).toString('base64url');return a;});
  const rows=[],modes=['reference','wasm-cold','wasm-retain'];let seq=0;
  for(const pattern of ['repeat','cycle','unique'])for(let round=0;round<3;round++)for(let k=0;k<3;k++){
    const mode=modes[(k+round)%3],backend=mode==='reference'?null:await createReuseBackend(bytes,sha,{capacity:mode==='wasm-cold'?0:4});
    const endToEnd=[],evaluation=[],sizes=[];const g=DurableQuorumGate.create(join(dir,'state-'+seq++),policy,{clock:()=>10000,...(backend?{evaluate:(q,p)=>{const t=timed(()=>backend.evaluate(q,p));evaluation.push(t.ns);return t.value;}}:{})});
    try{const receipts=new Set();for(const [i,identity] of workPattern(pattern,24).entries()){
      const q={job_id:n(i+1),roots:[n(identity)],max_hops:8};const t=timed(()=>{const s=issueJournal(g,journal,q,trust),r=executeJournal(g,s.challenge,votes(s),journal,q,trust);assert.deepEqual(verifyJournalReceipt(journal,q,trust,r),r);return r;});endToEnd.push(t.ns);receipts.add(t.value.receipt_sha256);sizes.push(Buffer.byteLength(JSON.stringify(t.value.result)));
    }assert.equal(receipts.size,24);rows.push({pattern,round,mode,stats:backend?.stats()??null,endToEnd,evaluation,result_json_bytes:sizes});}finally{g.close();}
  }
  const groups=[];for(const pattern of ['repeat','cycle','unique'])for(const mode of modes){const a=rows.filter(r=>r.pattern===pattern&&r.mode===mode),e=a.flatMap(r=>r.evaluation);groups.push({pattern,mode,end_to_end:summarize(a.flatMap(r=>r.endToEnd)),backend:e.length?summarize(e):null,hits:a.reduce((s,r)=>s+(r.stats?.hits??0),0),misses:a.reduce((s,r)=>s+(r.stats?.misses??0),0),result_json_bytes:summarize(a.flatMap(r=>r.result_json_bytes))});}
  console.log(JSON.stringify({schema:'turing.local-benchmark.v1',node:process.version,platform:process.platform,arch:process.arch,kernel_sha256:sha,graph:{nodes:64,edges:128},jobs_per_round:24,rounds:3,groups,rows},null,2));
}finally{rmSync(dir,{recursive:true,force:true});}
