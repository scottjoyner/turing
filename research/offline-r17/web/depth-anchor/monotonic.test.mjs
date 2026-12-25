import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,rm,unlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openMonotonicJournal} from './monotonic.mjs';
import {openAnchoredJournal} from './anchor.mjs';
import {config,frame} from './fixture.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {genesis} from '../poc009/chain.mjs';
import {createJournal} from '../depth-journal-incremental/journal.mjs';
async function dirs(fn){const root=await mkdtemp(join(tmpdir(),'r37-floor-'));try{const cfg=config(root);await mkdir(cfg.journal.dir,{mode:0o700});await mkdir(cfg.anchor.dir,{mode:0o700});await fn(cfg);}finally{await rm(root,{recursive:true,force:true});}}
const add=async(j,b,h)=>j.append(b,await digest(b),h);
const fresh=cfg=>openMonotonicJournal({...cfg,initialize:true,minimumHead:genesis()});
test('monotonic wrapper retains all 65536 observations and exact anchored cold recovery',()=>dirs(async cfg=>{
 const j=await fresh(cfg);let h=genesis(),out;for(let i=1;i<=16;i++){out=await add(j,frame(i,0,true),h);h=out.head;assert.deepEqual(j.minimumHead(),h);}
 assert.deepEqual(out.snapshot.result.voxels,[[16,16,17,65536]]);assert.equal((await readdir(cfg.anchor.dir)).filter(n=>n.startsWith('anchor-')).length,17);const cold=await openMonotonicJournal({...cfg,minimumHead:h});assert.deepEqual(await cold.recover(),out);assert.deepEqual(await (await openAnchoredJournal(cfg)).recover(),out);console.log(JSON.stringify({frames:16,observations:65536,anchorRecords:17,primaryCompatibility:true}));
}));
test('live floor and cold external minimum detect joint rollback without optional call flags',()=>dirs(async cfg=>{
 const j=await fresh(cfg),one=await add(j,frame(1),genesis()),two=await add(j,frame(2),one.head);const floor=j.minimumHead();floor.tag='0'.repeat(64);assert.deepEqual(j.minimumHead(),two.head);
 await unlink(join(cfg.anchor.dir,'anchor-02.json'));await unlink(join(cfg.journal.dir,'frame-02.json'));
 await assert.rejects(j.recover(),/trusted minimum/);await assert.rejects(add(j,frame(2),one.head),/trusted minimum/);await assert.rejects(j.adopt(one.head,two.head),/trusted minimum/);assert.deepEqual(j.minimumHead(),two.head);await assert.rejects(openMonotonicJournal({...cfg,minimumHead:two.head}),/trusted minimum/);assert.deepEqual((await (await openAnchoredJournal(cfg)).recover()).head,one.head);
}));
test('verified external extension raises floor; pending successors require explicit adoption',()=>dirs(async cfg=>{
 const j=await fresh(cfg),other=await openAnchoredJournal(cfg),one=await add(other,frame(1),genesis());assert.deepEqual(await j.recover(),one);assert.deepEqual(j.minimumHead(),one.head);
 const raw=await createJournal(cfg.journal),two=await add(raw,frame(2),one.head);await assert.rejects(j.recover(),/length/);const pending=await j.recover({allowPending:true});assert.equal(pending.pending,true);assert.deepEqual(j.minimumHead(),one.head);await assert.rejects(j.adopt(one.head,{seq:2,tag:'f'.repeat(64)}),/pending/);assert.deepEqual(j.minimumHead(),one.head);const result=await j.adopt(one.head,two.head);assert.deepEqual(j.minimumHead(),two.head);assert.deepEqual(result,await j.recover());
}));
test('minimum required, immutable input snapshot, same-instance overlap and stale refusal',()=>dirs(async cfg=>{
 await assert.rejects(openMonotonicJournal({...cfg,initialize:true}),/minimum/);await assert.rejects(openMonotonicJournal({...cfg,initialize:true,minimumHead:{seq:1,tag:'a'.repeat(64)}}),/genesis/);
 const floor=genesis(),promise=openMonotonicJournal({...cfg,initialize:true,minimumHead:floor});floor.tag='f'.repeat(64);const j=await promise,b=frame(1),hash=await digest(b),pending=j.append(b,hash,genesis());b.fill(0);await assert.rejects(j.recover(),/busy/);const one=await pending;assert.deepEqual(j.minimumHead(),one.head);await assert.rejects(add(j,frame(2),genesis()),/stale/);assert.deepEqual(await j.recover(),one);
}));
