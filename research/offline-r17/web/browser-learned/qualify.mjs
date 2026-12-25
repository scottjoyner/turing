import {createWorkerSession} from './client.mjs';
import {readBounded} from './bundle.mjs';
import {digest} from '../tokenizer/tokenizer.mjs';
const assert=(x,m)=>{if(!x)throw Error(m);},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function rejects(f,pattern){try{await f();}catch(e){assert(pattern.test(e.message),'unexpected rejection '+e.message);return;}throw Error('expected rejection');}
async function run(){
 const params=new URLSearchParams(location.search),pin=params.get('pin'),oracleHash=params.get('oracle');
 const bytes=await readBounded(new URL('./oracle.json',import.meta.url),1,1048576);
 assert(await digest(bytes)===oracleHash,'oracle digest');const expected=JSON.parse(new TextDecoder().decode(bytes));assert(expected.manifestHash===pin,'manifest pin');
 const s=await createWorkerSession(pin),checks=[];let count=0,logits=0;
 try{
  for(const {prompt,result} of expected.cases){const actual=await s.generate(prompt,31);assert(same(actual,result),'Node parity '+prompt);count+=actual.tokens.length;logits+=actual.logits.flat().length;}
  checks.push('32 held-out trajectories exact Node parity');
  const p=s.generate('AF',31);await rejects(()=>s.generate('KP',31),/busy/);const first=await p;
  await rejects(()=>s.generate('AZ',1),/unknown/);await rejects(()=>s.generate('AF',32),/budget/);await rejects(()=>s.generate('AF',0),/budget/);assert(same(await s.generate('AF',31),first),'replay after refusal');checks.push('busy and invalid requests refused; replay exact');
  first.tokens[0]=-1;assert((await s.generate('AF',31)).tokens[0]===0,'result isolation');checks.push('caller result mutation isolated');
  const t=await createWorkerSession(pin);try{assert(same(await t.generate('KP',31),expected.cases.find(x=>x.prompt==='KP').result),'second session');}finally{t.close();}checks.push('independent worker');
  const pending=s.generate('AF',31);s.close();await rejects(()=>pending,/closed/);await rejects(()=>s.generate('AF',1),/closed/);checks.push('close rejects pending and subsequent requests');
  const r=await createWorkerSession(pin);try{assert(same(await r.generate('AF',31),expected.cases.find(x=>x.prompt==='AF').result),'restart');}finally{r.close();}checks.push('fresh worker restart exact');
  await rejects(()=>createWorkerSession('0'.repeat(64)),/manifest digest/);checks.push('incorrect manifest pin refused');
  await rejects(()=>readBounded(new URL('../learned/checkpoint.bin',import.meta.url),1,16),/artifact size/);checks.push('stream body budget enforced');
  await rejects(()=>createWorkerSession(pin,{timeout:1}),/deadline/);checks.push('startup deadline terminates worker');
  return {status:'PASS',checks,trajectories:expected.cases.length,tokens:count,logits,manifestHash:pin,oracleHash};
 }finally{s.close();}
}
try{window.report=await run();}catch(e){window.report={status:'FAIL',error:String(e.stack||e)};}
document.querySelector('#result').textContent=JSON.stringify(window.report,null,2);
