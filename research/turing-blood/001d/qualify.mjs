import {writeFileSync,mkdirSync} from 'node:fs';
import {selectResident,validateManifest} from '../../../web/spatial-partitions.js';
import assert from 'node:assert/strict';
const out=new URL('./evidence/',import.meta.url);mkdirSync(out,{recursive:true});
const tag=x=>x.repeat(64),receipt={selection:{seq:2,tag:tag('1')},frame:{seq:1,tag:tag('2')},catalog:{seq:1,tag:tag('3')},stateHash:tag('4'),objectDigest:tag('5')};
let state=17311;function random(n){state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;}
const gap=(x,lo,hi)=>x<lo?lo-x:x>hi?x-hi:0;
const q=x=>{if(!Number.isSafeInteger(x*4)||Math.abs(x)>2176)throw Error('outside quarter-grid adapter');return x*4+8704;};
function candidate(m,c,p,mutation=''){
 const entries=validateManifest(m).partitions;
 const rows=entries.map((e,id)=>{const b=e.pin.bounds,x=gap(q(c.x),q(b.min[0]),q(b.max[0])),z=gap(q(c.z),q(b.min[2]),q(b.max[2]));return {id,e,d:x*x+(mutation==='no-z'?0:z*z)};});
 const ids=[];for(const a of rows){let rank=0,prefix=0;for(const b of rows){if(b.d<a.d||(b.d===a.d&&(mutation==='reverse-tie'?b.id>a.id:b.id<a.id))){rank++;prefix+=b.e.bytes;}}
 if((mutation==='cap'?rank<=p.maxPartitions:rank<p.maxPartitions)&&(mutation==='budget'?prefix+a.e.bytes<p.maxBytes:prefix+a.e.bytes<=p.maxBytes))ids.push(a.e.id);}
 return ids;
}
let cases=[],mutations=Object.fromEntries(['reverse-tie','budget','cap','no-z'].map(x=>[x,0]));
function trial(m,c,p){let expected=[],reason=null;try{expected=selectResident(m,c,p);}catch(e){reason=e.message;if(reason!=='nearest partition exceeds streaming budget')throw e;}assert.deepEqual(candidate(m,c,p),expected);for(const k of Object.keys(mutations))if(JSON.stringify(candidate(m,c,p,k))!==JSON.stringify(expected))mutations[k]++;cases.push({m,c,p,expected,reason});}
for(let n=1;n<=32;n++){
 const parts=Array.from({length:n},(_,i)=>{const x=(i%8)*4-16,z=Math.floor(i/8)*4-8;return {id:['Z','a','A','_','-'][i%5]+'_'+String(31-i).padStart(2,'0'),bytes:12+random(1200),pin:{digest:tag('d'),receipt,bounds:{min:[x,0,z],max:[x+2,2,z+2]}}};});
 const m={version:1,id:tag('a'),partitions:[...parts].reverse()};
 for(let j=0;j<20;j++){const c={x:(random(161)-80)/4,z:(random(97)-48)/4};if(j===0){c.x=-13;c.z=-7;}const p={maxPartitions:j===0?1:1+random(8),maxBytes:j===0?1500000:j===1?12:j===2?parts[0].bytes:12+random(4200)};trial(m,c,p);}
}
for(const mode of ['exact','prefix-stop']){
 const mk=(id,x,bytes)=>({id,bytes,pin:{digest:tag('d'),receipt,bounds:{min:[x,0,0],max:[x+1,1,1]}}});
 const m={version:1,id:tag('a'),partitions:mode==='exact'?[mk('a',0,100)]:[mk('b',4,12),mk('a',0,200)]};trial(m,{x:0,z:0},{maxPartitions:2,maxBytes:100});
}
assert.ok(Object.values(mutations).every(x=>x>0));
writeFileSync(new URL('cases.json',out),JSON.stringify(cases));
const summary={status:'host-model parity only; Blood compilation unverified',cases:cases.length,accepted:cases.filter(x=>x.expected.length).length,refused:cases.filter(x=>!x.expected.length).length,partition_decisions:cases.reduce((n,c)=>n+c.m.partitions.length,0),mutations,seed:17311};
writeFileSync(new URL('summary.json',out),JSON.stringify(summary,null,2)+'\n');console.log(summary);
