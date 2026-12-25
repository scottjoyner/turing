import {open,readdir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {createSeries as legacySeries} from '../depth-ingest/series.mjs';
import {createSeries as incrementalSeries} from '../depth-incremental/series.mjs';
import {createJournal} from '../depth-journal-incremental/journal.mjs';
import {digest} from '../depth-ingest/format.mjs';
import {verifyChain} from '../poc009/chain.mjs';

const SHA=/^[a-f0-9]{64}$/,LIMIT=16,MAX=24576;
const same=(a,b)=>a.seq===b.seq&&a.tag===b.tag;
const name=i=>`frame-${String(i).padStart(2,'0')}.json`;
function checkedHead(h){
 if(!h||!Number.isInteger(h.seq)||h.seq<0||h.seq>LIMIT||typeof h.tag!=='string'||!SHA.test(h.tag))throw Error('trusted head');
 return {seq:h.seq,tag:h.tag};
}
function config(c){
 if(!c||typeof c.dir!=='string'||!c.dir||typeof c.stream!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(c.stream)||typeof c.moduleHash!=='string'||!SHA.test(c.moduleHash)||!(c.moduleBytes instanceof Uint8Array)||!(c.moduleBytes.buffer instanceof ArrayBuffer)||c.moduleBytes.length<8||c.moduleBytes.length>65536)throw Error('migration configuration');
 return {dir:resolve(c.dir),stream:c.stream,key:c.key,moduleHash:c.moduleHash,moduleBytes:new Uint8Array(c.moduleBytes)};
}
async function privateDir(dir){const s=await lstat(dir);if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('private journal directory');return s;}
async function readEntry(path){
 const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await f.stat();if(!s.isFile()||s.size<1||s.size>MAX)throw Error('record size');
  const b=Buffer.alloc(MAX+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}
  if(n!==s.size||n>MAX)throw Error('record size');
  const raw=b.subarray(0,n).toString('utf8'),a=JSON.parse(raw);
  if(!a||typeof a.frame!=='string'||a.frame.length>21976||!a.record)throw Error('record format');
  const frame=new Uint8Array(Buffer.from(a.frame,'base64'));
  if(frame.length<100||frame.length>16480||JSON.stringify({record:a.record,frame:Buffer.from(frame).toString('base64')})!==raw)throw Error('record format');
  return {record:a.record,frame};
 }finally{await f.close();}
}

// The source is an immutable authenticated snapshot, never a writable journal.
// The caller owns both trust anchors and must persist each returned target head.
export async function prepareMigration({source,target,sourceHead}){
 const src=config(source),dst=config(target),trusted=checkedHead(sourceHead);
 if(!trusted.seq)throw Error('empty source');
 if(src.stream===dst.stream||src.dir===dst.dir||src.moduleHash===dst.moduleHash)throw Error('distinct migration domains required');
 const a=await privateDir(src.dir),b=await privateDir(dst.dir);
 if(a.dev===b.dev&&a.ino===b.ino)throw Error('distinct migration directories required');
 const files=(await readdir(src.dir)).filter(n=>n.startsWith('frame-')).sort();
 if(files.length!==trusted.seq||files.some((n,i)=>n!==name(i+1)))throw Error('source journal length or sequence');
 const entries=[];for(const n of files)entries.push(await readEntry(join(src.dir,n)));
 await verifyChain(src.key,src.stream,entries.map(x=>x.record),trusted,LIMIT);
 const old=await legacySeries(src.moduleBytes,src.moduleHash),next=await incrementalSeries(dst.moduleBytes,dst.moduleHash);
 let previous=old.snapshot(),candidate=next.snapshot();const expected=[candidate.head],frames=[];
 for(const {record,frame} of entries){
  const hash=await digest(frame);
  previous=await old.append(frame,hash,previous.head);
  const payload=Buffer.from(JSON.stringify(['turing/depth-journal/v1',src.moduleHash,hash,previous.head.seq,previous.head.tag]),'utf8').toString('hex');
  if(record.payload!==payload)throw Error('source replay binding');
  candidate=await next.append(frame,hash,candidate.head);
  if(JSON.stringify(previous.result)!==JSON.stringify(candidate.result))throw Error('migration geometry mismatch');
  expected.push(candidate.head);frames.push({frame,hash});
 }
 const journal=await createJournal(dst);
 async function inspect(head,{allowPending=false}={}){
  const h=checkedHead(head),r=await journal.recover(h,{allowPending:allowPending===true});
  if(r.head.seq>frames.length||!same(r.snapshot.head,expected[r.head.seq]))throw Error('target prefix mismatch');
  return {head:r.head,pending:r.pending,complete:!r.pending&&r.head.seq===frames.length,snapshot:r.snapshot};
 }
 async function advance(head){
  const h=checkedHead(head),r=await inspect(h);
  if(r.complete)return r;
  const {frame,hash}=frames[h.seq],out=await journal.append(frame,hash,h);
  if(!same(out.snapshot.head,expected[out.head.seq]))throw Error('target replay mismatch');
  return {head:out.head,pending:false,complete:out.head.seq===frames.length,snapshot:out.snapshot};
 }
 return Object.freeze({sourceHead:Object.freeze(trusted),frameCount:frames.length,inspect,advance});
}
