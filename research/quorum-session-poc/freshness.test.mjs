import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifiedReuseLink} from './reuse.mjs';
import {generateKeyPairSync,sign} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {EvidenceIndex} from './evidence.mjs';
import {DependencyTracker,dependencyObservation} from './freshness.mjs';
import {DurableQuorumGate} from './durable.mjs';
import {anchorBytes,rootDigest} from './quorum.mjs';
import {compute} from './execution.mjs';
const keys=Array.from({length:5},()=>generateKeyPairSync('ed25519'));
const pub=k=>k.publicKey.export({format:'jwk'}).x;
const root={authority_id:'authority-test',public_key_base64url:pub(keys[0]),network_id:'net',tenant_id:'tenant',namespace_id:'world',registry_id:'reg',contract_id:'contract'};
const floor={generation:2,receipt_sha256:'a'.repeat(64),contract_ref:{registry_id:'reg',contract_id:'contract',version:1,digest_sha256:'b'.repeat(64)}};
const pins=keys.slice(1,4).map((k,i)=>({witness_id:`witness-${i}`,public_key_base64url:pub(k)}));
const policy=()=>structuredClone({root,floor,pins,threshold:2});
const n=i=>i.toString(16).padStart(32,'0');
const job=(i=100)=>({schema:'turing.reachability.v1',job_id:n(i),nodes:[n(1),n(2),n(3),n(4)],edges:[[n(1),n(2)],[n(2),n(3)],[n(3),n(1)]],roots:[n(1)],max_hops:2});
function fixture(t,evaluate){const dir=mkdtempSync(join(tmpdir(),'turing-exec-')),path=join(dir,'state.db');let now=10000;const hs=[];const get=(create,p=policy())=>{const g=DurableQuorumGate[create?'create':'open'](path,p,{clock:()=>now,evaluate});hs.push(g);return g;};t.after(()=>{for(const g of hs)try{g.close()}catch{}rmSync(dir,{recursive:true,force:true});});return {path,create:()=>get(true),open:p=>get(false,p),set:v=>now=v};}
function votes(s){return [0,1].map(i=>{const a={schema:'turing.authority-witness.v1',witness_id:pins[i].witness_id,root_sha256:rootDigest(root),floor:s.floor,challenge:s.challenge,issued_at_ms:s.issued_at_ms,expires_at_ms:s.expires_at_ms,signature_base64url:''};a.signature_base64url=sign(null,anchorBytes(a),keys[i+1].privateKey).toString('base64url');return a;});}
import {journalSigningBytes,journalHead,journalRequest,issueJournal,executeJournal,verifyJournalReceipt} from './journal.mjs';
const signer={signer_id:'journal-test',public_key_base64url:pub(keys[4])};
const events=()=>[{seq:1,op:'put_node',node_id:n(1)},{seq:2,op:'put_node',node_id:n(2)},{seq:3,op:'put_node',node_id:n(3)},{seq:4,op:'put_edge',from:n(1),to:n(2)},{seq:5,op:'put_edge',from:n(2),to:n(3)}];
function seal(changes={},key=keys[4]){const j={schema:'turing.signed-journal-reference.v1',signer_id:signer.signer_id,signer_key:signer.public_key_base64url,root_sha256:rootDigest(root),floor:structuredClone(floor),events:events(),signature_base64url:'',...changes};j.signature_base64url=sign(null,journalSigningBytes(j),key.privateKey).toString('base64url');return j;}
const trust=(j,p=policy(),s=signer)=>({policy:p,signer:s,expectedHead:journalHead(j)});
const query={job_id:n(100),roots:[n(1)],max_hops:2};
const pin={root_sha256:rootDigest(root),kernel_sha256:'c'.repeat(64)};
function bundle(g,j=seal(),q=query,p=trust(j)){const s=issueJournal(g,j,q,p),receipt=executeJournal(g,s.challenge,votes(s),j,q,p);return {journal:j,query:q,receipt,link:verifiedReuseLink(j,q,p,receipt,pin.kernel_sha256)};}
function setup(t){const f=fixture(t),g=f.create(),file=f.path+'.index',index=EvidenceIndex.create(file,pin);t.after(()=>{try{index.close()}catch{}});return {g,file,index};}
const genesis={revision:1,previous_sha256:'0'.repeat(64)};
function observe(tr,j,q,p,k=pin.kernel_sha256,pos=genesis){const o=dependencyObservation(j,q,p,k,pos);return tr.observe(j,q,p,k,pos,o.observation_sha256);}
const successor=o=>({revision:o.revision+1,previous_sha256:o.observation_sha256});
const tracker=()=>new DependencyTracker(pin.root_sha256);
test('matching historical evidence is candidate only; job ID does not affect freshness',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),o=observe(tr,b.journal,{...query,job_id:n(999)},p);const r=tr.compare(b,p,pin.kernel_sha256,o.observation_sha256);assert.equal(r.status,'MATCHES_PINNED_OBSERVATION');assert.deepEqual(r.changes,[]);assert.equal(r.authorizes_execution,false);assert.equal(r.economic_decision,'NOT_EVALUATED');});
test('changed query identifies input dependency only',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),o=observe(tr,b.journal,{...query,max_hops:1},p);assert.deepEqual(tr.compare(b,p,pin.kernel_sha256,o.observation_sha256).changes,['input_sha256']);});
test('kernel changes are identified without relabeling historical evidence',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),o=observe(tr,b.journal,query,p,'d'.repeat(64));assert.deepEqual(tr.compare(b,p,pin.kernel_sha256,o.observation_sha256).changes,['kernel_sha256']);assert.throws(()=>tr.compare(b,p,'d'.repeat(64),o.observation_sha256),/link mismatch/);});
test('same materialized graph with different signed history changes journal and input',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),j=seal({events:[...events(),{seq:6,op:'put_node',node_id:n(9)},{seq:7,op:'delete_node',node_id:n(9)}]}),tr=tracker(),o=observe(tr,j,query,trust(j));assert.deepEqual(tr.compare(b,p,pin.kernel_sha256,o.observation_sha256).changes,['journal_sha256','input_sha256']);});
test('membership change is separately reported',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),o=observe(tr,b.journal,query,{...p,policy:{...p.policy,threshold:3}});assert.deepEqual(tr.compare(b,p,pin.kernel_sha256,o.observation_sha256).changes,['policy_sha256']);});
test('current independently pinned digest required before compare',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker();assert.throws(()=>tr.compare(b,p,pin.kernel_sha256,'0'.repeat(64)),/current dependency pin/);observe(tr,b.journal,query,p);assert.throws(()=>tr.compare(b,p,pin.kernel_sha256,'0'.repeat(64)),/current dependency pin/);});
test('observe refuses missing or substituted independent pin',()=>{const j=seal(),p=trust(j),tr=tracker();for(const bad of [undefined,'0'.repeat(64)])assert.throws(()=>tr.observe(j,query,p,pin.kernel_sha256,genesis,bad),/pin mismatch/);});
test('advance exact predecessor; stale supplied pin cannot compare',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),a=observe(tr,b.journal,query,p),o=observe(tr,b.journal,{...query,max_hops:1},p,pin.kernel_sha256,successor(a));assert.equal(o.revision,2);assert.throws(()=>tr.compare(b,p,pin.kernel_sha256,a.observation_sha256),/current dependency pin/);assert.equal(tr.compare(b,p,pin.kernel_sha256,o.observation_sha256).status,'CHANGED');});
test('idempotent observation and returned object isolation',()=>{const j=seal(),p=trust(j),tr=tracker(),a=observe(tr,j,query,p),saved=structuredClone(a);a.source.floor.generation=100;assert.deepEqual(observe(tr,j,query,p),saved);});
test('rollback, same revision fork, skipped revision and wrong predecessor refused',()=>{const j=seal(),p=trust(j),tr=tracker(),a=observe(tr,j,query,p),b=observe(tr,j,query,p,pin.kernel_sha256,successor(a));assert.throws(()=>observe(tr,j,query,p),/rollback/);assert.throws(()=>observe(tr,j,{...query,max_hops:0},p,pin.kernel_sha256,successor(a)),/fork/);assert.throws(()=>observe(tr,j,query,p,pin.kernel_sha256,{revision:4,previous_sha256:b.observation_sha256}),/predecessor/);assert.throws(()=>observe(tr,j,query,p,pin.kernel_sha256,{revision:3,previous_sha256:a.observation_sha256}),/predecessor/);assert.deepEqual(observe(tr,j,query,p,pin.kernel_sha256,successor(a)),b);});
test('same generation authority fork and older authority refused on advance',()=>{const j=seal(),p=trust(j),tr=tracker(),a=observe(tr,j,query,p);for(const f of [{...floor,receipt_sha256:'d'.repeat(64)},{...floor,generation:1}]){const k=seal({floor:f}),q=trust(k,{...policy(),floor:f});assert.throws(()=>observe(tr,k,query,q,pin.kernel_sha256,successor(a)),/authority rollback or fork/);}});
test('newer floor changes dependency identity; old receipt remains historically verifiable',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),a=observe(tr,b.journal,query,p),f={...floor,generation:3,receipt_sha256:'d'.repeat(64)},j=seal({floor:f}),o=observe(tr,j,query,trust(j,{...policy(),floor:f}),pin.kernel_sha256,successor(a));assert.deepEqual(tr.compare(b,p,pin.kernel_sha256,o.observation_sha256).changes,['floor','journal_sha256','input_sha256']);});
test('historical evidence cannot be compared against earlier authority as current',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),f={...floor,generation:1},j=seal({floor:f}),tr=tracker(),o=observe(tr,j,query,trust(j,{...policy(),floor:f}));assert.throws(()=>tr.compare(b,p,pin.kernel_sha256,o.observation_sha256),/historical authority ahead/);});
test('journal signature and original evidence verified independently',t=>{const g=fixture(t).create(),b=bundle(g),p=trust(b.journal),tr=tracker(),o=observe(tr,b.journal,query,p);assert.throws(()=>observe(tr,{...b.journal,signature_base64url:'A'.repeat(86)},query,p),/signature/);assert.throws(()=>tr.compare({...b,link:{...b.link,receipt_sha256:'0'.repeat(64)}},p,pin.kernel_sha256,o.observation_sha256),/link mismatch/);});
test('strict position fields and safe integer bounds',()=>{const j=seal(),p=trust(j);for(const pos of [{...genesis,extra:1},{...genesis,revision:0},{...genesis,revision:2},{...genesis,previous_sha256:'a'.repeat(64)},{...genesis,revision:2**53}])assert.throws(()=>dependencyObservation(j,query,p,pin.kernel_sha256,pos),/invalid dependency position/);});
test('fresh tracker has no durable high-water mark: independent pin remains essential',()=>{const j=seal(),p=trust(j),a=tracker(),o=observe(a,j,query,p);observe(a,j,{...query,max_hops:0},p,pin.kernel_sha256,successor(o));const fresh=tracker();assert.deepEqual(observe(fresh,j,query,p),o);});
