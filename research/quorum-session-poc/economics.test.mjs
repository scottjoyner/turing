import test from 'node:test';
import assert from 'node:assert/strict';
import {optimalCost,policyCost} from './economics.mjs';
const row=(i,miss=10,hit=1,insert=2,size=1)=>({key:i.toString(16).padStart(64,'0'),size,miss,hit,insert});
// Independent brute force with explicit sets, no bitmasks, memoization or shared transition logic.
function brute(rows,cap,hold,cache=[]){if(!rows.length)return 0;const [r,...rest]=rows,hit=cache.some(x=>x.key===r.key),pool=hit?cache:[...cache,r];let best=Infinity;function search(i,keep){if(i===pool.length){const size=keep.reduce((n,x)=>n+x.size,0);if(size<=cap)best=Math.min(best,(hit?r.hit:r.miss)+(!hit&&keep.some(x=>x.key===r.key)?r.insert:0)+size*hold+brute(rest,cap,hold,keep));return;}search(i+1,keep);search(i+1,[...keep,pool[i]]);}search(0,[]);return best;}
test('empty and zero capacity',()=>{assert.equal(optimalCost([],0,0),0);assert.equal(optimalCost([row(1),row(1)],0,0),20);});
test('repeat can be profitable',()=>{const t=Array(4).fill(row(1));assert.equal(optimalCost(t,1,0),15);assert.equal(policyCost(t,1,0,'always').cost,15);});
test('expensive retention is rejected by optimum',()=>{const t=Array(4).fill(row(1));assert.equal(optimalCost(t,1,20),40);assert.ok(policyCost(t,1,20,'always').cost>40);});
test('variable sizes, costs and distinct generations',()=>{const t=[row(1,8,1,1,2),row(2,9,1,2,1),row(1,20,1,1,2),row(3),row(2)];assert.equal(optimalCost(t,2,1),brute(t,2,1));});
test('oracle equals independent exhaustive search across 729 cases; causal policies never beat optimum',()=>{let n=0;for(let a=0;a<27;a++)for(let b=0;b<3;b++)for(let c=0;c<3;c++)for(let d=0;d<3;d++){const t=[row(a%3),row(Math.floor(a/3)%3),row(Math.floor(a/9)),row(b,7,2,3),row(c,15,1,1)];const opt=optimalCost(t,d,1);assert.equal(opt,brute(t,d,1));for(const p of ['cold','always','repeat'])assert.ok(policyCost(t,d,1,p).cost>=opt);n++;}assert.equal(n,729);});
test('strict model limits and identity size consistency',()=>{for(const t of [[{...row(1),miss:-1}],[row(1),row(1,10,1,2,2)],Array.from({length:9},(_,i)=>row(i)),Array(65).fill(row(1)),[{...row(1),extra:1}]])assert.throws(()=>optimalCost(t,3,1));assert.throws(()=>optimalCost([],65,1));assert.throws(()=>policyCost([],1,1,'future'));});
test('policy decisions causal across shared prefix',()=>{const t=[row(1),row(1),row(2)],a=policyCost(t,1,1,'repeat'),b=policyCost([...t,row(3)],1,1,'repeat');assert.equal(a.hits,b.hits);assert.equal(a.insertions,b.insertions);});
